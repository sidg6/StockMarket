// A newly listed share has only a few days of prices. Its page must still open, with a chart.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { makeMarket, startMockNse } from '../demo/mockNse.js';
import { loadConfig } from '../server/config.js';
import { dayBefore, monthsBefore, todayIst } from '../server/dates.js';
import { startServer } from '../server/index.js';
import { McpError } from '../server/mcpClient.js';
import { NseData } from '../server/nse.js';

const market = makeMarket();
const listed = market.dates.slice(-15);
market.stocks.push({
  symbol: 'DEMONEW',
  high52: 700,
  actions: [],
  bars: listed.map((date, i) => ({ date, open: 640 + i, high: 660 + i, low: 630 + i, close: 650 + i, prevClose: 649 + i, volume: 500000 + i, totalTradedValue: (650 + i) * 500000, deliveryQty: 0 })),
});

let nse;
let app;
let base;
let dir;
before(async () => {
  nse = await startMockNse({ market });
  dir = await mkdtemp(path.join(os.tmpdir(), 'listing-'));
  app = await startServer({ ...loadConfig([], {}), port: 0, dataDir: dir, eodUrl: nse.eodUrl, liveUrl: nse.liveUrl, gapMs: 0 });
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => {
  app.server.close();
  app.server.closeAllConnections();
  await rm(dir, { recursive: true, force: true });
});

const get = async (url) => {
  const res = await fetch(base + url);
  return { status: res.status, body: await res.json() };
};
const asked = () => nse.mock.log.filter((c) => c.name === 'get_stock_history' && c.args.symbol === 'DEMONEW').length;

test('the page of a share listed 15 days ago has its prices, without the figures that need 21', async () => {
  const { status, body } = await get('/api/stock/DEMONEW');
  assert.equal(status, 200);
  assert.deepEqual(body.bars.map((b) => b.date), listed);
  assert.equal(body.metrics, null);
  assert.deepEqual(body.patterns, []);
  assert.equal(asked(), 2, 'its days, and one look further back');
});

test('NSE is not asked for prices from before the listing', async () => {
  const { body } = await get('/api/stock/DEMONEW/older');
  assert.equal(body.complete, true);
  assert.equal(body.bars.length, 15);
  assert.equal(asked(), 2);
});

// NSE's words for "nothing that far back" are not known. Whatever they are, a new share keeps its days.
const answering = (first, error = new McpError('Something NSE says in its own words')) => {
  const data = new NseData({ eod: {}, live: {}, limit: (run) => run() });
  data.call = async (server, name, { endDate }) => {
    if (endDate !== 'today') throw error;
    return first;
  };
  return data;
};
const rows = (dates) => dates.map((date) => ({ date, open: 10, high: 11, low: 9, close: 10, volume: 100 }));
const since = monthsBefore(todayIst(), 12);

test("an error about the months before a new listing doesn't lose its prices", async () => {
  const bars = await answering({ data: rows(listed) }).history('DEMONEW', { since });
  assert.equal(bars.length, 15);
});

test('the same error for an older share is still an error, so no gap is saved', async () => {
  const quarter = [];
  for (let date = todayIst(); date > monthsBefore(todayIst(), 3); date = dayBefore(date)) quarter.unshift(date);
  await assert.rejects(answering({ data: rows(quarter) }).history('DEMOOLD', { since }), /own words/);
});

test('a dropped connection is still an error for a new share, so it is tried again', async () => {
  const dropped = new McpError('Could not reach NSE', { transient: true });
  await assert.rejects(answering({ data: rows(listed) }, dropped).history('DEMONEW', { since }), /Could not reach/);
});
