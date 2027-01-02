// The whole path: MCP handshake, NSE tool calls, scan, saved files and the HTTP API.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startMockNse } from '../demo/mockNse.js';
import { loadConfig } from '../server/config.js';
import { startServer } from '../server/index.js';
import { hasPriceGap } from '../shared/adjust.js';

let nse;
let app;
let base;
let dir;

const get = async (url) => (await fetch(base + url)).json();
const calls = (name) => nse.mock.log.filter((c) => c.name === name).length;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let firstScan;
let opened;

before(async () => {
  nse = await startMockNse({ liveAhead: true });
  dir = await mkdtemp(path.join(os.tmpdir(), 'desk-'));
  const config = { ...loadConfig([], {}), port: 0, dataDir: dir, eodUrl: nse.eodUrl, liveUrl: nse.liveUrl, gapMs: 0 };
  app = await startServer(config);
  base = `http://127.0.0.1:${app.server.address().port}`;
});

after(async () => {
  app.server.close();
  app.server.closeAllConnections();
  await rm(dir, { recursive: true, force: true });
});

test('shows results while the first scan is still running', async () => {
  // Hold the scan after three stocks so there is a moment to look at it.
  const analyze = app.scanner.analyzeSymbol.bind(app.scanner);
  let release;
  const held = new Promise((resolve) => (release = resolve));
  let started = 0;
  app.scanner.analyzeSymbol = async (...args) => {
    if (++started > 3) await held;
    return analyze(...args);
  };

  app.scanner.start();
  while ((app.scanner.partial?.stocks.length ?? 0) < 3) await sleep(10);
  const early = (await get('/api/scan/latest')).scan;
  assert.equal(early.partial, true);
  assert.equal(early.stocks.length, 3);
  opened = early.stocks[0].symbol;
  const detail = await get(`/api/stock/${opened}`);
  assert.equal(detail.live, true, 'the live candle is there before the scan is saved');

  release();
  await app.scanner.current;
  app.scanner.analyzeSymbol = analyze;
  assert.equal(app.scanner.progress.error, null);
  const { scan } = await get('/api/scan/latest');
  assert.equal(scan.partial, undefined);
  assert.ok(scan.stocks.length > 3);
  firstScan = scan;
});

test('asks for little: four pages of history, and corporate actions only where prices jump', async () => {
  const history = nse.mock.log.filter((c) => c.name === 'get_stock_history');
  const pages = new Map();
  for (const { args } of history) pages.set(args.symbol, (pages.get(args.symbol) ?? 0) + 1);
  assert.equal(Math.max(...pages.values()), 4);
  const asked = nse.mock.log.filter((c) => c.name === 'get_corporate_actions').map((c) => c.args.symbol);
  assert.ok(asked.includes('DEMOAUTO') && asked.includes('DEMOENERGY'), 'the split and the bonus are looked up');
  assert.ok(asked.length < pages.size / 4, `only a few stocks are looked up, not ${asked.length} of ${pages.size}`);
  for (const symbol of asked) {
    // Apart from the stock whose detail view was opened above, each one has a jump in its prices.
    if (symbol !== opened) assert.ok(hasPriceGap((await app.store.getSymbol(symbol)).bars), symbol);
  }
});

test('scans the market and saves the result', async () => {
  app.scanner.start();
  await app.scanner.current;
  assert.equal(app.scanner.progress.error, null);
  const { scan } = await get('/api/scan/latest');
  assert.equal(scan.intraday, true, 'live candle is added during market hours');
  assert.equal(scan.failed, 0);
  assert.ok(scan.stocks.length > 10);
  const split = scan.stocks.find((s) => s.symbol === 'DEMOAUTO');
  assert.ok(split.ceilings['252'].above, '52-week breakout survives a 1:5 split in its history');
  assert.equal(split.adjusted, true);
  assert.deepEqual(split.warnings, []);
});

test('the second scan reuses saved history', async () => {
  const before = calls('get_stock_history');
  app.scanner.start();
  await app.scanner.current;
  assert.equal(calls('get_stock_history'), before);
});

test('the next day costs one request per 50 stocks and gives the same answer', async () => {
  // Put every saved history back to how it looked the day before.
  const symbols = await app.store.symbols();
  for (const symbol of symbols) {
    const record = await app.store.getSymbol(symbol);
    record.bars.pop();
    record.checked = record.bars.at(-1).date;
    await app.store.putSymbol(symbol, record);
  }
  const history = calls('get_stock_history');
  app.scanner.start();
  await app.scanner.current;
  assert.equal(calls('get_bulk_quote'), 1);
  assert.equal(calls('get_stock_history'), history + 1, 'one ordinary download to check the quick ones against');
  const { scan } = await get('/api/scan/latest');
  assert.deepEqual(scan.stocks, firstScan.stocks);
});

test('falls back to stock-by-stock downloads if the quick update fails', async () => {
  const symbols = await app.store.symbols();
  for (const symbol of symbols) {
    const record = await app.store.getSymbol(symbol);
    record.bars.pop();
    record.checked = record.bars.at(-1).date;
    await app.store.putSymbol(symbol, record);
  }
  const bulk = app.nse.bulkQuotes;
  app.nse.bulkQuotes = async () => {
    throw new Error('not available');
  };
  const history = calls('get_stock_history');
  app.scanner.start();
  await app.scanner.current;
  app.nse.bulkQuotes = bulk;
  assert.ok(calls('get_stock_history') >= history + firstScan.stocks.length);
  const { scan } = await get('/api/scan/latest');
  assert.deepEqual(scan.stocks, firstScan.stocks);
});

test('reconnects when NSE drops the session', async () => {
  nse.mock.sessions.clear();
  const found = await get('/api/search?q=demo');
  assert.ok(found.results.length > 0);
});

test('serves stock detail, market, watchlist, history and export', async () => {
  const detail = await get('/api/stock/DEMOAUTO');
  assert.ok(detail.bars.length > 200);
  assert.equal(detail.adjusted.length, 1);
  const market = await get('/api/market');
  assert.deepEqual(market.errors, []);
  assert.equal(market.movers.gainers.length, 10);
  assert.equal(market.topValue.length, 10);

  const json = { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' };
  const watch = await (await fetch(`${base}/api/watchlist/DEMOBANK`, json)).json();
  assert.deepEqual(watch.symbols, ['DEMOBANK']);
  assert.equal((await fetch(`${base}/api/watchlist/DEMOBANK`, { method: 'PUT' })).status, 415);
  assert.equal((await fetch(`${base}/api/stock/..%2Fsettings`)).status, 400);

  const history = await get('/api/history');
  assert.equal(history.days.length, 1);
  assert.ok(history.days[0].signals > 0);
  const csv = await (await fetch(`${base}/api/export?type=csv`)).text();
  assert.match(csv.split('\n')[0], /^symbol,date,close/);
  const all = await get('/api/export');
  assert.ok(Object.keys(all.prices).length > 10);
});

test('older prices for long charts arrive a few pages at a time, and only once', async () => {
  const detail = await get('/api/stock/DEMOAUTO');
  let older = await get('/api/stock/DEMOAUTO/older');
  assert.equal(older.complete, false, 'one call does not fetch five years');
  for (let call = 1; call < 10 && !older.complete; call++) older = await get('/api/stock/DEMOAUTO/older');
  assert.equal(older.complete, true);
  assert.ok(older.bars.length > 1000, `about five years, got ${older.bars.length} days`);
  assert.equal(new Set(older.bars.map((b) => b.date)).size, older.bars.length, 'no day twice');
  const prices = (bars) => bars.map((b) => [b.date, b.close]);
  assert.deepEqual(prices(older.bars.slice(-detail.bars.length)), prices(detail.bars), 'the recent days match the stock page');

  const before = calls('get_stock_history');
  await get('/api/stock/DEMOAUTO/older');
  assert.equal(calls('get_stock_history'), before, 'saved prices are not asked for again');
  assert.ok((await get('/api/export')).olderPrices.DEMOAUTO.length > 500);
});
