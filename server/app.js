// HTTP API plus static files. The browser only ever talks to this server:
// NSE's MCP endpoints refuse cross-origin requests from other web pages.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { analyze, SYMBOL_RE } from '../shared/breakout.js';
import { findPatterns } from '../shared/patterns.js';
import { ROOT } from './config.js';
import { historySummary, scanOutcome } from './history.js';
import { addUpload, marginFor, UploadError, uploadStatus } from './margin.js';
import { createPatternReport, latestOfAll } from './patterns.js';
import { cleanSettings, PATTERN_COUNTS } from './scanner.js';

const PUBLIC = path.join(ROOT, 'public');
const MAX_UPLOAD = 8e6; // NSE's files are far smaller
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.map': 'application/json' };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(req, res, status, body, type = 'application/json', extra = {}) {
  let data = Buffer.from(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  const headers = { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra };
  if (data.length > 2000 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
    data = gzipSync(data);
    headers['Content-Encoding'] = 'gzip';
  }
  res.writeHead(status, headers);
  res.end(data);
}

async function readBody(req) {
  // Requiring JSON means another website can't post here without a CORS preflight, which is never granted.
  if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'Send JSON');
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 65536) throw new HttpError(413, 'Request too large');
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

/** A file added on the Data tab, sent as it is, with its name in a header. */
async function readUploadBody(req) {
  // As above: another website can't send these headers without a preflight.
  const name = req.headers['x-file-name'];
  if (req.headers['content-type'] !== 'application/octet-stream' || !name) throw new HttpError(415, 'Send the file and its name');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_UPLOAD) throw new HttpError(413, 'That file is too large to be one of the NSE files');
    chunks.push(chunk);
  }
  try {
    return { buffer: Buffer.concat(chunks), name: path.basename(decodeURIComponent(name)).slice(0, 120) };
  } catch {
    throw new HttpError(400, "The file's name can't be read");
  }
}

const symbolFrom = (raw) => {
  const symbol = decodeURIComponent(raw).toUpperCase();
  if (!SYMBOL_RE.test(symbol)) throw new HttpError(400, 'Not a valid NSE symbol');
  return symbol;
};

const csvColumns = ['symbol', 'date', 'close', 'changePct', 'volRatio', 'turnoverCr', 'rsi14', 'score'];
function toCsv(scan) {
  const cell = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : (v ?? ''));
  const header = [...csvColumns, 'ceiling20', 'ceiling50', 'ceiling52w'];
  const rows = (scan?.stocks ?? []).map((s) =>
    [...csvColumns.map((c) => cell(s[c])), ...['20', '50', '252'].map((k) => cell(s.ceilings[k]?.level))].join(','),
  );
  return [header.join(','), ...rows].join('\n');
}

export function createApp({ config, store, nse, scanner, clients }) {
  const connection = { eod: { state: 'checking' }, live: { state: 'checking' } };
  let checkedAt = 0;
  let market = null;

  function checkConnections() {
    if (Date.now() - checkedAt < 60000) return;
    checkedAt = Date.now();
    for (const [name, client] of Object.entries(clients)) {
      client.listTools().then(
        (tools) => (connection[name] = { state: 'ok', tools: tools.length }),
        (err) => (connection[name] = { state: 'error', message: err.message }),
      );
    }
  }
  checkConnections();

  const patternReport = createPatternReport({ store, scanner, nse, config });

  async function readMarket() {
    if (market && Date.now() - market.at < 60000) return market.body;
    const [breadth, movers, topValue] = await Promise.allSettled([nse.breadth(), nse.movers(10), nse.topByValue(10)]);
    if (breadth.status === 'fulfilled') await store.putBreadth(breadth.value);
    const value = (r) => (r.status === 'fulfilled' ? r.value : null);
    const body = {
      breadth: value(breadth),
      movers: value(movers),
      topValue: value(topValue),
      errors: [breadth, movers, topValue].filter((r) => r.status === 'rejected').map((r) => r.reason.message),
      days: Object.values(await store.getBreadth()).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20),
    };
    if (!body.errors.length) market = { at: Date.now(), body };
    return body;
  }

  // Whichever scan ran last tells which day it is.
  const tradingDay = async (scan) => scan?.tradingDate ?? scanner.partial?.tradingDate ?? (await nse.breadth()).date;
  const quoteFor = async (symbol, scan) => scanner.quotes.get(symbol) ?? (scan ? (await store.getMarket(scan.date)).find((q) => q.symbol === symbol) : null);
  const adjustments = (applied) => applied.map((a) => ({ exDate: a.exDate, purpose: a.purpose || a.type, multiplier: a.multiplier }));

  async function stockDetail(symbol) {
    const scan = await latestOfAll(store);
    const tradingDate = await tradingDay(scan);
    let record;
    const notes = [];
    try {
      record = await scanner.loadSymbol(symbol, tradingDate, { wantActions: true });
    } catch (err) {
      record = await store.getSymbol(symbol);
      if (!record) throw new HttpError(502, `Couldn't load ${symbol}: ${err.message}`);
      notes.push(`Showing saved prices. NSE could not be reached: ${err.message}`);
    }
    const { bars, warnings, applied, live } = scanner.series(record, await quoteFor(symbol, scan));
    return {
      symbol,
      live,
      bars: bars.slice(-320),
      metrics: analyze(bars),
      patterns: findPatterns(bars),
      actions: [...record.actions].sort((a, b) => b.exDate.localeCompare(a.exDate)).slice(0, 12),
      actionsKnown: Boolean(record.actionsAt),
      adjusted: adjustments(applied),
      warnings: [...notes, ...warnings],
      margin: await marginFor(store, symbol),
    };
  }

  /** The longer history behind the week and month charts. Asked for again until it says complete. */
  async function olderDetail(symbol) {
    const scan = await latestOfAll(store);
    let record = await store.getSymbol(symbol);
    if (!record?.bars.length || !record.actionsAt) record = await scanner.loadSymbol(symbol, await tradingDay(scan), { wantActions: true });
    let older;
    try {
      older = await scanner.loadOlder(symbol, record);
    } catch (err) {
      throw new HttpError(502, `Couldn't load older prices for ${symbol}: ${err.message}`);
    }
    // Saved prices for a day the stored year also has give way to the newer copy.
    const merged = new Map([...older.bars, ...record.bars].map((b) => [b.date, b]));
    const all = { ...record, bars: [...merged.values()].sort((a, b) => a.date.localeCompare(b.date)) };
    const { bars, warnings, applied } = scanner.series(all, await quoteFor(symbol, scan), { checkLast: Infinity });
    return { symbol, bars, complete: older.complete, adjusted: adjustments(applied), warnings };
  }

  const routes = [
    ['GET', /^\/api\/status$/, async () => {
      checkConnections();
      return { demo: config.demo, connection, scan: scanner.progress, storage: await store.stats() };
    }],
    // Until the first scan is saved, show what the running one has analysed so far.
    ['GET', /^\/api\/scan\/latest$/, async () => ({
      scan: (await store.latestScan()) ?? (scanner.partial?.stocks.length ? scanner.partial : null),
    })],
    ['POST', /^\/api\/scan$/, async ({ req }) => {
      const { mode, count } = await readBody(req);
      const kind = mode === 'quick' || mode === 'patterns' ? mode : 'full';
      const started = await scanner.start(kind, { count: PATTERN_COUNTS.includes(count) ? count : PATTERN_COUNTS[0] });
      if (!started) throw new HttpError(409, 'A scan is already running');
      // A hosted copy returns a run number here, for its background job.
      return started.run ? { started: true, run: started.run } : { started: true };
    }],
    ['GET', /^\/api\/quick\/latest$/, async () => ({ scan: await store.getQuick() })],
    ['GET', /^\/api\/patterns$/, patternReport],
    ['GET', /^\/api\/stock\/([^/]+)$/, ({ match }) => stockDetail(symbolFrom(match[1]))],
    ['GET', /^\/api\/stock\/([^/]+)\/older$/, ({ match }) => olderDetail(symbolFrom(match[1]))],
    ['GET', /^\/api\/market$/, readMarket],
    ['GET', /^\/api\/margin$/, () => uploadStatus(store)],
    ['POST', /^\/api\/margin$/, async ({ req }) => {
      const { buffer, name } = await readUploadBody(req);
      try {
        const added = await addUpload(store, buffer, name);
        return { added, ...(await uploadStatus(store)) };
      } catch (err) {
        if (err instanceof UploadError) throw new HttpError(400, err.message);
        throw err;
      }
    }],
    ['GET', /^\/api\/search$/, async ({ url }) => {
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, 40);
      return { results: q.length < 2 ? [] : await nse.search(q) };
    }],
    ['GET', /^\/api\/watchlist$/, async () => ({ symbols: await store.getWatchlist() })],
    ['PUT', /^\/api\/watchlist\/([^/]+)$/, async ({ req, match }) => {
      await readBody(req);
      return { symbols: await store.setWatched(symbolFrom(match[1]), true) };
    }],
    ['DELETE', /^\/api\/watchlist\/([^/]+)$/, async ({ req, match }) => {
      await readBody(req);
      return { symbols: await store.setWatched(symbolFrom(match[1]), false) };
    }],
    ['GET', /^\/api\/settings$/, async () => ({ settings: cleanSettings(await store.getSettings()) })],
    ['PUT', /^\/api\/settings$/, async ({ req }) => {
      const settings = cleanSettings(await readBody(req));
      await store.putSettings(settings);
      return { settings };
    }],
    ['GET', /^\/api\/history$/, async () => ({ days: await historySummary(store) })],
    ['GET', /^\/api\/history\/(\d{4}-\d{2}-\d{2})$/, async ({ match }) => {
      const result = await scanOutcome(store, match[1]);
      if (!result) throw new HttpError(404, 'No scan saved for that date');
      return result;
    }],
  ];

  async function exportData(req, res, url) {
    const attach = (name) => ({ 'Content-Disposition': `attachment; filename="${name}"` });
    if (url.searchParams.get('type') === 'csv') {
      const scan = await store.latestScan();
      return send(req, res, 200, toCsv(scan), 'text/csv', attach(`breakout-scan-${scan?.date ?? 'empty'}.csv`));
    }
    const all = { exportedAt: new Date().toISOString(), watchlist: await store.getWatchlist(), settings: await store.getSettings(), breadth: await store.getBreadth(), scans: [], margin: [], shares: [], prices: {}, olderPrices: {} };
    for (const date of await store.scanDates()) all.scans.push(await store.getScan(date));
    for (const date of await store.marginDates()) all.margin.push(await store.getMargin(date));
    for (const date of await store.shareDates()) all.shares.push(await store.getShares(date));
    for (const symbol of await store.symbols()) all.prices[symbol] = await store.getSymbol(symbol);
    for (const symbol of await store.olderSymbols()) all.olderPrices[symbol] = (await store.getOlder(symbol)).bars;
    return send(req, res, 200, all, 'application/json', attach('breakout-desk-data.json'));
  }

  async function serveFile(req, res, pathname) {
    const file = path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname);
    if (!file.startsWith(PUBLIC + path.sep)) throw new HttpError(404, 'Not found');
    try {
      send(req, res, 200, await readFile(file), TYPES[path.extname(file)] ?? 'application/octet-stream');
    } catch {
      throw new HttpError(404, pathname.startsWith('/dist/') ? 'App not built yet. Run: npm run build' : 'Not found');
    }
  }

  return async function handle(req, res) {
    try {
      // When listening on this computer only, refuse other host names (DNS rebinding).
      if (config.host === '127.0.0.1' && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) {
        throw new HttpError(403, 'Open this app at http://localhost');
      }
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/export' && req.method === 'GET') return await exportData(req, res, url);
      if (url.pathname.startsWith('/api/')) {
        for (const [method, pattern, handler] of routes) {
          const match = req.method === method && url.pathname.match(pattern);
          if (match) return send(req, res, 200, await handler({ req, url, match }));
        }
        throw new HttpError(404, 'Unknown API route');
      }
      if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed');
      return await serveFile(req, res, url.pathname);
    } catch (err) {
      const status = err.status && err instanceof HttpError ? err.status : err.name === 'McpError' ? 502 : 500;
      if (status === 500) console.error(err);
      return send(req, res, status, { error: status === 500 ? 'Something went wrong on the server. See its console.' : err.message });
    }
  };
}
