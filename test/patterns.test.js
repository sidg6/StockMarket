// Chart and candle patterns: each rule on a made-up shape, on prices with no shape, and through the server.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startMockNse } from '../demo/mockNse.js';
import { SHAPES, shapeBars } from '../demo/shapes.js';
import { loadConfig } from '../server/config.js';
import { startServer } from '../server/index.js';
import { cleanSettings, mostTraded } from '../server/scanner.js';
import { findPatterns, PATTERN, PATTERNS } from '../shared/patterns.js';
import { applyPatterns, DEFAULT_PATTERN_FILTERS, sortPatterns } from '../src/filters.js';

const dates = Array.from({ length: 360 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10));
const example = (id, seed = 1) => shapeBars(SHAPES[id], dates.slice(0, 330), { seed });
const find = (bars, id) => findPatterns(bars).find((p) => p.id === id);
const chartPatterns = (bars) => findPatterns(bars).filter((p) => PATTERN[p.id].group === 'chart').map((p) => p.id);
const flat = (date, price) => ({ date, open: price, high: price * 1.002, low: price * 0.998, close: price, volume: 1000000 });

/** The same numbers every run. */
function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('every pattern has an example, and its rule finds it', () => {
  assert.deepEqual(Object.keys(SHAPES).sort(), PATTERNS.map((p) => p.id).sort());
  for (const { id, side, group } of PATTERNS) {
    for (let seed = 1; seed <= 5; seed++) {
      const found = find(example(id, seed), id);
      assert.ok(found, `${id}, seed ${seed}`);
      assert.equal(found.side, side);
      const expected = group === 'candle' ? 'seen' : id.startsWith('triple') ? 'forming' : 'broken';
      assert.equal(found.status, expected, `${id}, seed ${seed}`);
      assert.ok(found.level > 0 && found.start < found.date + 'z');
    }
  }
});

test('a double bottom is forming until a close clears the neckline, and dropped if the lows give way', () => {
  const bars = example('double-bottom');
  const broke = find(bars, 'double-bottom');
  const at = bars.findIndex((b) => b.date === broke.date);
  assert.ok(broke.distancePct > 0);
  assert.ok(broke.volRatio > 1.5, 'heavier volume on the break');

  const early = bars.slice(0, at - 2);
  const forming = find(early, 'double-bottom');
  assert.equal(forming.status, 'forming');
  assert.ok(forming.distancePct < 0, 'still under the neckline');
  assert.equal(forming.volRatio, null);

  const lows = Math.min(...forming.points.map((p) => p.price));
  const failed = [...early, flat(dates[early.length], lows * 0.95)];
  assert.equal(find(failed, 'double-bottom'), undefined);
});

test('a breakout from weeks ago, or one that fell straight back, is no longer listed', () => {
  const bars = example('double-bottom');
  const last = bars.at(-1).close;
  const later = [...bars, ...dates.slice(330, 355).map((d) => flat(d, last))];
  assert.equal(find(later, 'double-bottom'), undefined);
  const { level } = find(bars, 'double-bottom');
  assert.equal(find([...bars, flat(dates[330], level * 0.93)], 'double-bottom'), undefined);
});

test('quiet or steadily trending prices make no chart pattern', () => {
  for (const drift of [0, 0.004, -0.004]) {
    const bars = dates.slice(0, 300).map((d, i) => flat(d, 500 * (1 + drift) ** i));
    assert.deepEqual(chartPatterns(bars), [], `drift ${drift}`);
  }
});

test('the bearish rules are the bullish ones turned upside down', () => {
  const upsideDown = (bars) => bars.map((b) => ({ ...b, open: 20000 / b.open, high: 20000 / b.low, low: 20000 / b.high, close: 20000 / b.close }));
  for (const { id, side } of PATTERNS.filter((p) => p.side === 'bull')) {
    const bars = example(id);
    const up = find(bars, id);
    const twin = findPatterns(upsideDown(bars)).find((p) => p.side !== side && p.date === up.date && p.start === up.start && p.status === up.status);
    assert.ok(twin, id);
    assert.ok(Math.abs(twin.level * up.level - 20000) < 0.01, `${id}: the level is mirrored too`);
  }
});

test('on random prices most charts show nothing', () => {
  const rand = random(7);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
  const charts = 600;
  const hits = {};
  let any = 0;
  for (let n = 0; n < charts; n++) {
    const swing = 0.012 + rand() * 0.025;
    let close = 500;
    const bars = dates.slice(0, 300).map((date) => {
      const open = close * Math.exp(gauss() * swing * 0.3);
      close = open * Math.exp(gauss() * swing * 0.9);
      const high = Math.max(open, close) * Math.exp(Math.abs(gauss()) * swing * 0.4);
      const low = Math.min(open, close) * Math.exp(-Math.abs(gauss()) * swing * 0.4);
      return { date, open, high, low, close, volume: 1000 };
    });
    const found = chartPatterns(bars);
    if (found.length) any++;
    for (const id of found) hits[id] = (hits[id] ?? 0) + 1;
  }
  // Shapes do turn up by chance. These limits catch a rule that has been loosened too far.
  assert.ok(any / charts < 0.45, `${any} of ${charts} charts`);
  for (const [id, n] of Object.entries(hits)) assert.ok(n / charts < 0.11, `${id}: ${n} of ${charts}`);
});

test('pattern filters: type, stage, volume and search', () => {
  const row = (symbol, id, extra) => ({ symbol, id, status: 'broken', volRatio: 2, close: 100, turnoverCr: 10, age: 1, distancePct: 1, changePct: 1, ...extra });
  const rows = [row('AAA', 'double-bottom'), row('BBB', 'bull-flag', { volRatio: 1, age: 0, distancePct: -4 }), row('CCC', 'double-bottom', { status: 'forming', volRatio: null, close: 900 })];
  const pick = (change, options) => applyPatterns(rows, { ...DEFAULT_PATTERN_FILTERS, ...change }, options).map((r) => r.symbol);
  assert.deepEqual(pick({}), ['AAA', 'BBB', 'CCC']);
  assert.deepEqual(pick({ types: ['double-bottom'] }), ['AAA', 'CCC']);
  assert.deepEqual(pick({ types: ['double-bottom', 'bull-flag'], status: 'broken' }), ['AAA', 'BBB']);
  assert.deepEqual(pick({ volume: true }), ['AAA']);
  assert.deepEqual(pick({ maxPrice: '500' }), ['AAA', 'BBB']);
  assert.deepEqual(pick({ types: ['bull-flag'] }, { query: 'cc' }), ['CCC'], 'a search looks past the filters');
  assert.deepEqual(sortPatterns(rows, 'newest').map((r) => r.symbol), ['BBB', 'AAA', 'CCC']);
  assert.deepEqual(sortPatterns(rows, 'near').map((r) => r.symbol), ['AAA', 'CCC', 'BBB']);
});

test('the stocks checked are the most traded ones, rising or falling', () => {
  const quote = (symbol, valueCr, changePct, extra) => ({ symbol, series: 'EQ', ltp: 100, valueCr, changePct, ...extra });
  const quotes = [quote('SMALL', 1, 9), quote('FALLING', 50, -8), quote('PENNY', 90, 1, { ltp: 4 }), quote('BIG', 70, 0), quote('BOND', 99, 0, { series: 'GS' })];
  assert.deepEqual(mostTraded(quotes, cleanSettings({}), 2), ['BIG', 'FALLING']);
});

let nse;
let app;
let base;
let dir;
const get = async (url) => (await fetch(base + url)).json();
const calls = (name) => nse.mock.log.filter((c) => c.name === name).length;
const scan = async (body) => {
  const res = await fetch(`${base}/api/scan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal(res.status, 200);
  await app.scanner.current;
  assert.equal(app.scanner.progress.error, null);
};

before(async () => {
  nse = await startMockNse({ liveAhead: true, shapes: true });
  dir = await mkdtemp(path.join(os.tmpdir(), 'patterns-'));
  const config = { ...loadConfig([], {}), port: 0, dataDir: dir, eodUrl: nse.eodUrl, liveUrl: nse.liveUrl, gapMs: 0 };
  app = await startServer(config);
  base = `http://127.0.0.1:${app.server.address().port}`;
});

after(async () => {
  app.server.close();
  app.server.closeAllConnections();
  await rm(dir, { recursive: true, force: true });
});

test('with nothing saved there is nothing to show', async () => {
  const report = await get('/api/patterns');
  assert.deepEqual([report.rows, report.checked, report.plan], [[], 0, null]);
  assert.equal(nse.mock.log.length, 0, 'looking at the tabs asks NSE for nothing');
});

test('Find patterns downloads a year once, and lists every example', async () => {
  await scan({ mode: 'patterns', count: 100 });
  const stocks = nse.mock.market.stocks.length;
  assert.equal(calls('get_stock_history'), stocks * 4);

  const report = await get('/api/patterns');
  assert.equal(report.checked, stocks);
  assert.equal(report.stale, 0);
  assert.equal(report.plan['100'].missing, 0);
  for (const stock of nse.mock.market.stocks.filter((s) => s.shape)) {
    const row = report.rows.find((r) => r.symbol === stock.symbol && r.id === stock.shape);
    assert.ok(row, `${stock.symbol} ${stock.shape}`);
    assert.ok(row.spark.length >= 20 && row.spark.length <= 61);
    assert.equal(row.lines, undefined, 'drawing details are left to the stock page');
  }
  assert.equal((await get('/api/scan/latest')).scan, null, 'it is not a breakout scan');

  const detail = await get('/api/stock/DEMOGLASS');
  const drawn = detail.patterns.find((p) => p.id === 'double-bottom');
  assert.equal(drawn.points.length, 2);
  assert.ok(drawn.lines.length > 0 && detail.bars.some((b) => b.date === drawn.points[0].date));

  await scan({ mode: 'patterns', count: 100 });
  assert.equal(calls('get_stock_history'), stocks * 4, 'saved prices are not downloaded again');
});

test('stocks with old prices are left out rather than shown as current', async () => {
  const record = await app.store.getSymbol('DEMOGLASS');
  record.bars = record.bars.slice(0, -3);
  await app.store.putSymbol('DEMOGLASS', record);
  const report = await get('/api/patterns');
  assert.equal(report.stale, 1);
  assert.equal(report.rows.filter((r) => r.symbol === 'DEMOGLASS').length, 0);
});
