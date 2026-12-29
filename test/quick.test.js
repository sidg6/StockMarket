// The quick scan reads only the market list; a stock's year of prices is loaded when it is opened.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startMockNse } from '../demo/mockNse.js';
import { loadConfig } from '../server/config.js';
import { startServer } from '../server/index.js';
import { quickRow } from '../server/scanner.js';
import { applyQuick, DEFAULT_QUICK } from '../src/filters.js';

let nse;
let app;
let base;
let dir;

const get = async (url) => (await fetch(base + url)).json();
const calls = () => nse.mock.log.reduce((by, c) => ({ ...by, [c.name]: (by[c.name] ?? 0) + 1 }), {});

before(async () => {
  nse = await startMockNse({ liveAhead: true });
  dir = await mkdtemp(path.join(os.tmpdir(), 'quick-'));
  const config = { ...loadConfig([], {}), port: 0, dataDir: dir, eodUrl: nse.eodUrl, liveUrl: nse.liveUrl, gapMs: 0 };
  app = await startServer(config);
  base = `http://127.0.0.1:${app.server.address().port}`;
});

after(async () => {
  app.server.close();
  app.server.closeAllConnections();
  await rm(dir, { recursive: true, force: true });
});

test('a new high means today reached the highest price of the year', () => {
  const quote = { symbol: 'A', series: 'EQ', ltp: 98, high: 100, changePct: 2, volume: 10, valueCr: 9, high52: 100 };
  assert.equal(quickRow(quote).newHigh, true);
  assert.equal(quickRow({ ...quote, high: 99 }).newHigh, false);
  assert.equal(quickRow({ ...quote, high52: null }).newHigh, false);
  assert.equal(Math.round(quickRow(quote).from52wHighPct), -2);
});

test('asks only for the day and the market list', async () => {
  const started = await fetch(`${base}/api/scan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"mode":"quick"}' });
  assert.equal(started.status, 200);
  await app.scanner.current;
  assert.equal(app.scanner.progress.error, null);
  assert.deepEqual(calls(), { get_market_breadth: 1, cm_get_equity_stocks: 36 });

  const { scan } = await get('/api/quick/latest');
  assert.ok(scan.stocks.length > 10);
  assert.ok(applyQuick(scan.stocks, DEFAULT_QUICK).length > 0, 'some stocks made a new 52-week high');
  assert.equal((await get('/api/scan/latest')).scan, null, 'a full scan is kept separately');
});

test('opening a stock loads its year', async () => {
  const { scan } = await get('/api/quick/latest');
  const { symbol } = applyQuick(scan.stocks, DEFAULT_QUICK)[0];
  const before = calls();
  const detail = await get(`/api/stock/${symbol}`);
  assert.equal(calls().get_stock_history - (before.get_stock_history ?? 0), 4);
  assert.equal(detail.live, true, 'today is on the chart during market hours');
  assert.ok(detail.metrics.ceilings['252'], 'there is enough history for the 52-week ceiling');
  assert.ok(detail.metrics.volRatio > 0);

  const again = calls().get_stock_history;
  await get(`/api/stock/${symbol}`);
  assert.equal(calls().get_stock_history, again, 'it is saved, so opening it again asks for nothing more');
});

test('a quick scan leaves the full scan and its history alone', async () => {
  app.scanner.start();
  await app.scanner.current;
  const full = (await get('/api/scan/latest')).scan;
  app.scanner.start('quick');
  await app.scanner.current;
  assert.deepEqual((await get('/api/scan/latest')).scan, full);
  assert.equal((await get('/api/history')).days.length, 1);
});
