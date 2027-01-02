// Support and resistance, weekly and monthly candles, and the chart's indicators.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atrPct, bollingerSeries, emaSeries, macdSeries, rsi, rsiSeries, supertrendSeries } from '../shared/indicators.js';
import { autoSwing, findLevels, turningPoints } from '../shared/levels.js';
import { toTimeframe } from '../shared/timeframes.js';

const isoDay = (n) => new Date(Date.UTC(2025, 0, 6 + n)).toISOString().slice(0, 10); // day 0 is a Monday

/** Candles that walk in steps of 2 from one price to the next. */
function walk(...prices) {
  const closes = [prices[0]];
  for (const goal of prices.slice(1)) {
    const from = closes.at(-1);
    const steps = Math.ceil(Math.abs(goal - from) / 2);
    for (let i = 1; i <= steps; i++) closes.push(from + ((goal - from) * i) / steps);
  }
  return closes.map((close, i) => ({ date: isoDay(i), open: close, high: close + 0.5, low: close - 0.5, close, volume: 1000 }));
}

test('a swing needs lower highs, or higher lows, on both sides', () => {
  const turns = turningPoints(walk(100, 120, 100, 110), 2);
  assert.deepEqual(turns.map((t) => [t.kind, t.price]), [['high', 120.5], ['low', 99.5]]);
  // The very last candles cannot be turns yet: nothing after them confirms it.
  assert.equal(turningPoints(walk(100, 120), 2).length, 0);
});

test('levels are where price turned down and bounced, more than once', () => {
  const found = findLevels(walk(110, 120, 100, 120, 100, 120, 100, 110));
  assert.equal(found.resistance.length, 1);
  assert.equal(found.support.length, 1);
  const [top] = found.resistance;
  const [floor] = found.support;
  assert.equal(top.price, 120.5);
  assert.deepEqual([top.rejected, top.bounced, top.touches.length], [3, 0, 3]);
  assert.equal(floor.price, 99.5);
  assert.deepEqual([floor.rejected, floor.bounced], [0, 3]);
  assert.equal(top.lastDate, top.touches.at(-1).date);
});

test('turns at nearly the same price are one level, and old resistance becomes support', () => {
  // Wicks turn down at about 120 twice, price breaks through, then bounces on it from above.
  const found = findLevels(walk(100, 119.5, 108, 119.7, 108, 140, 120.6, 134, 120.4, 130));
  const floor = found.support[0];
  assert.ok(Math.abs(floor.price - 120) < 0.5, `support at ${floor.price}`);
  assert.deepEqual([floor.rejected, floor.bounced], [2, 2]);
  assert.ok(floor.high - floor.low < 0.5);
});

test('above every earlier turn there is no resistance, and one turn is marked as one', () => {
  const found = findLevels(walk(100, 112, 104, 130));
  assert.equal(found.resistance.length, 0);
  assert.ok(found.support.length === 1 && found.support[0].touches.length === 1);
});

test('the period asked for is the period used', () => {
  // Three turns at 160 long ago, then a quieter range between 100 and 120.
  const bars = walk(130, 160, 130, 160, 130, 160, 100, 120, 100, 120, 100, 110);
  const all = findLevels(bars);
  assert.ok(all.resistance.some((l) => Math.abs(l.price - 160.5) < 1));
  const from = bars.findIndex((b, i) => i > 60 && b.close === 100);
  const recent = findLevels(bars, { from });
  assert.ok(recent.resistance.length > 0);
  assert.ok([...recent.resistance, ...recent.support].every((l) => l.price < 125 && l.touches.every((t) => t.i >= from)));
});

test('levels respect the number asked for, and too few candles give none', () => {
  const bars = walk(100, 160, 140, 180, 120, 150, 110, 170, 130, 165, 105, 145);
  assert.ok(findLevels(bars, { perSide: 1 }).support.length <= 1);
  assert.ok(findLevels(bars, { perSide: 1 }).resistance.length <= 1);
  assert.deepEqual(findLevels(bars.slice(0, 8)).support, []);
  assert.equal(autoSwing(63), 2);
  assert.equal(autoSwing(250), 5);
});

test('weekly and monthly candles open with the first day and close with the last', () => {
  const day = (date, open, high, low, close, volume) => ({ date, open, high, low, close, volume });
  const days = [
    day('2025-01-29', 100, 105, 99, 104, 10), // Wednesday
    day('2025-01-31', 104, 111, 103, 108, 20), // Friday
    day('2025-02-03', 108, 109, 95, 96, 30), // Monday
    day('2025-02-07', 96, 101, 94, 100, 40),
  ];
  const weeks = toTimeframe(days, 'W');
  assert.deepEqual(weeks.map((w) => [w.from, w.date, w.open, w.high, w.low, w.close, w.volume]), [
    ['2025-01-29', '2025-01-31', 100, 111, 99, 108, 30],
    ['2025-02-03', '2025-02-07', 108, 109, 94, 100, 70],
  ]);
  assert.deepEqual(toTimeframe(days, 'M').map((m) => [m.date, m.close]), [['2025-01-31', 108], ['2025-02-07', 100]]);
  assert.equal(toTimeframe(days, 'D'), days);
});

test('averages, RSI, bands, MACD and supertrend', () => {
  assert.deepEqual(emaSeries([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  assert.deepEqual(emaSeries([1, 2], 3), [null, null]);

  const rising = Array.from({ length: 60 }, (_, i) => 100 + i);
  assert.equal(rsiSeries(rising, 14)[13], null);
  assert.equal(rsiSeries(rising, 14)[14], 100);
  assert.equal(rsi(rising.slice().reverse()), 0);
  assert.equal(rsi(new Array(30).fill(5)), 50);
  assert.equal(rsi([1, 2, 3]), null);

  const flat = bollingerSeries(new Array(25).fill(10), 20, 2).at(-1);
  assert.deepEqual(flat, { mid: 10, upper: 10, lower: 10 });
  const spread = bollingerSeries(rising, 20, 2).at(-1);
  assert.ok(Math.abs(spread.upper - spread.mid - 2 * Math.sqrt(33.25)) < 1e-9);

  const macd = macdSeries(rising);
  assert.equal(macd[24], null);
  assert.ok(macd.at(-1).macd > 0 && Math.abs(macd.at(-1).hist) < 1e-9);
  assert.equal(macd[25].signal, null);
  assert.equal(typeof macd[33].signal, 'number');

  const up = walk(100, 160);
  const trail = supertrendSeries(up, 10, 3).at(-1);
  assert.ok(trail.up && trail.value < up.at(-1).close);
  const turned = walk(100, 160, 100);
  const after = supertrendSeries(turned, 10, 3).at(-1);
  assert.ok(!after.up && after.value > turned.at(-1).close);
  assert.equal(atrPct(up.slice(0, 10)), null);
  assert.ok(Math.abs(atrPct(up) - (2.5 / 160) * 100) < 1e-9);
});
