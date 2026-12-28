// The whole path: MCP handshake, NSE tool calls, scan, saved files and the HTTP API.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startMockNse } from '../demo/mockNse.js';
import { loadConfig } from '../server/config.js';
import { startServer } from '../server/index.js';

let nse;
let app;
let base;
let dir;

const get = async (url) => (await fetch(base + url)).json();
const calls = (name) => nse.mock.log.filter((c) => c.name === name).length;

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
