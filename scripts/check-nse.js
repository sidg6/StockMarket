// Tries every NSE tool Breakout Desk relies on and says what works.
//
//   node scripts/check-nse.js            check the real NSE servers with RELIANCE
//   node scripts/check-nse.js INFY       use another symbol
//   node scripts/check-nse.js --demo     check this script against the built-in sample server
//
// Raw replies are saved (shortened) to nse-check.json in the data folder. If a line
// fails, that file shows what NSE actually sent, which is what a fix needs.

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { monthsBefore, todayIst } from '../server/dates.js';
import { createLimiter } from '../server/limiter.js';
import { McpClient } from '../server/mcpClient.js';
import { NseData, normalizeQuotes } from '../server/nse.js';

const config = loadConfig();
if (config.demo) {
  const { startMockNse } = await import('../demo/mockNse.js');
  Object.assign(config, await startMockNse());
}
const symbol = (process.argv.slice(2).find((a) => !a.startsWith('--')) ?? (config.demo ? 'DEMOENERGY' : 'RELIANCE')).toUpperCase();

const clients = { eod: new McpClient(config.eodUrl), live: new McpClient(config.liveUrl) };
const nse = new NseData({ ...clients, limit: createLimiter(config.concurrency, config.demo ? 0 : config.gapMs) });
const report = { checkedAt: new Date().toISOString(), symbol, servers: {}, results: [], calls: [] };

// Keep a shortened copy of everything sent and received.
const shorten = (v) => {
  if (Array.isArray(v)) return v.length > 3 ? [...v.slice(0, 3).map(shorten), `and ${v.length - 3} more`] : v.map(shorten);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shorten(x)]));
  return typeof v === 'string' && v.length > 400 ? `${v.slice(0, 400)}...` : v;
};
for (const [server, client] of Object.entries(clients)) {
  const callTool = client.callTool.bind(client);
  client.callTool = async (tool, args) => {
    const entry = { server, tool, args };
    report.calls.push(entry);
    try {
      const reply = await callTool(tool, args);
      entry.reply = shorten(reply);
      return reply;
    } catch (err) {
      entry.error = err.message;
      throw err;
    }
  };
}

let failed = 0;
const line = (ok, label, detail) => {
  report.results.push({ ok, label, detail });
  console.log(`${ok ? '✓' : '✗'} ${label}: ${detail}`);
  if (!ok) failed++;
};
const need = (condition, message) => {
  if (!condition) throw new Error(message);
};
async function check(label, task) {
  try {
    line(true, label, await task());
  } catch (err) {
    line(false, label, err.message);
  }
}

const up = {};
for (const [server, name, url] of [['eod', 'End-of-day server', config.eodUrl], ['live', 'Live server', config.liveUrl]]) {
  await check(name, async () => {
    const tools = await clients[server].listTools();
    report.servers[server] = { url, tools: tools.map((t) => ({ name: t.name, inputSchema: t.inputSchema })) };
    up[server] = true;
    return `connected to ${url}, ${tools.length} tools`;
  });
}

let lastBar;
if (up.eod) {
  await check('Market breadth', async () => {
    const b = await nse.breadth();
    need(b.advances !== null && b.declines !== null, 'no rise and fall counts in the reply');
    return `${b.date}: ${b.advances} rose, ${b.declines} fell`;
  });
  await check('Price history', async () => {
    const bars = await nse.history(symbol, { maxPages: 1 });
    need(bars.length > 20, `only ${bars.length} days for ${symbol}`);
    need(bars.every((b) => b.high >= b.low && b.volume >= 0), 'some days have impossible prices');
    lastBar = bars.at(-1);
    return `${bars.length} days of ${symbol}, ${bars[0].date} to ${lastBar.date}, last close ${lastBar.close}, volume ${lastBar.volume}`;
  });
  await check('Older history pages', async () => {
    const since = monthsBefore(todayIst(), 7);
    const bars = await nse.history(symbol, { since, maxPages: 3 });
    need(bars.length > 80, `only ${bars.length} days over three pages, so paging is not working`);
    return `${bars.length} days back to ${bars[0].date}`;
  });
  await check('Quick daily update', async () => {
    const q = (await nse.bulkQuotes([symbol])).get(symbol);
    const agrees = lastBar && q?.date === lastBar.date
      && Math.abs(q.close / lastBar.close - 1) <= 0.001 && Math.abs(q.volume / lastBar.volume - 1) <= 0.01;
    need(agrees, `does not match the price history, so scans will download stock by stock (slower, still correct): ${JSON.stringify(q ?? null)}`);
    return `${symbol} ${q.close} on ${q.date}, agrees with history`;
  });
  await check('Corporate actions', async () => {
    const actions = await nse.corporateActions(symbol);
    const last = actions.at(-1);
    return actions.length ? `${actions.length} found, for example "${last.purpose || last.type}" on ${last.exDate}` : `none listed for ${symbol}`;
  });
  await check('Most traded', async () => {
    const rows = await nse.topByValue(5);
    need(rows.length > 0, 'no rows');
    return rows.map((r) => r.symbol).join(', ');
  });
  await check('Symbol search', async () => {
    const rows = await nse.search(symbol.slice(0, 4));
    need(rows.length > 0, 'no rows');
    return rows.slice(0, 4).map((r) => r.symbol).join(', ');
  });
}

if (up.live) {
  await check('Live equity list', async () => {
    const prefix = symbol.slice(0, 3);
    const payload = await nse.call('live', 'cm_get_equity_stocks', { count: 500, symbolFilter: prefix });
    const rows = normalizeQuotes(payload);
    const q = rows.find((r) => r.symbol === symbol);
    need(q, `${symbol} was not in the reply (${rows.length} rows)`);
    need(rows.every((r) => r.symbol.startsWith(prefix)), 'the symbol filter is ignored, so a scan would miss stocks');
    need(q.volume > 0 && q.valueCr > 0 && q.date, `volume, turnover or date is missing: ${JSON.stringify(q)}`);
    need(q.high52, `the 52-week high is missing, so the quick scan cannot show new highs: ${JSON.stringify(q)}`);
    const agrees = lastBar && (q.date === lastBar.date ? Math.abs(q.ltp / lastBar.close - 1) < 0.01 : Math.abs(q.prevClose / lastBar.close - 1) < 0.01);
    return `${symbol} ${q.ltp} on ${q.date}, turnover ₹${q.valueCr.toFixed(0)} Cr, 52-week high ${q.high52}${lastBar ? (agrees ? ', agrees with history' : ', does NOT line up with history (check it)') : ''}`;
  });
  await check('Gainers and losers', async () => {
    const m = await nse.movers(5);
    need(m.gainers.length && m.losers.length, `${m.gainers.length} gainers and ${m.losers.length} losers`);
    return `${m.gainers[0].symbol} ${m.gainers[0].changePct}% and ${m.losers[0].symbol} ${m.losers[0].changePct}%`;
  });
}

await mkdir(config.dataDir, { recursive: true });
const file = path.join(config.dataDir, 'nse-check.json');
await writeFile(file, `${JSON.stringify(report, null, 2)}\n`);
console.log(`\n${failed ? `${failed} check${failed === 1 ? '' : 's'} failed.` : 'Everything Breakout Desk needs is working.'}`);
console.log(`Replies saved to ${file}`);
process.exit(failed ? 1 : 0);
