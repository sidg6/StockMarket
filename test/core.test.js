import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildArgs, normalizeActions, normalizeBars, normalizeQuote, turnoverCr } from '../server/nse.js';
import { liveBar, prefilter, cleanSettings } from '../server/scanner.js';
import { parseToolResult } from '../server/mcpClient.js';
import { toIsoDate, istDate } from '../server/dates.js';
import { adjustBars, hasPriceGap, shareMultiplier } from '../shared/adjust.js';
import { analyze } from '../shared/breakout.js';

const bar = (i, close, extra = {}) => ({
  date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
  open: close, high: close * 1.01, low: close * 0.99, close, prevClose: close, volume: 1000, value: close * 1000, ...extra,
});

test('a close above the previous 20 highs on heavy volume is a fresh breakout', () => {
  const bars = Array.from({ length: 60 }, (_, i) => bar(i, 100));
  bars.push(bar(60, 105, { volume: 3000 }));
  const m = analyze(bars);
  assert.equal(m.ceilings['20'].above, true);
  assert.equal(m.ceilings['20'].fresh, true);
  assert.equal(m.ceilings['50'].above, true);
  assert.equal(m.ceilings['252'], null, 'not enough history for a 52-week ceiling');
  assert.equal(m.volRatio, 3);
});

test('a touch of the ceiling is not a breakout', () => {
  const bars = Array.from({ length: 60 }, (_, i) => bar(i, 100));
  bars.push(bar(60, 101));
  assert.equal(analyze(bars).ceilings['20'].above, false);
});

test('splits and bonuses are adjusted whichever way the factor is quoted', () => {
  const raw = [bar(0, 500), bar(1, 505), bar(2, 101), bar(3, 102)];
  for (const factor of [5, 0.2, null]) {
    const action = { exDate: raw[2].date, type: 'SPLIT', purpose: 'Split From Rs 10/- To Rs 2/-', factor };
    const { bars, applied } = adjustBars(raw, [action]);
    assert.equal(applied.length, 1);
    assert.equal(bars[0].close, 100);
    assert.equal(bars[0].volume, 5000);
    assert.equal(bars[2].close, 101);
  }
  assert.equal(shareMultiplier({ type: 'BONUS', purpose: 'Bonus 2:1' }).toFixed(4), '0.3333');
  assert.equal(shareMultiplier({ type: 'DIVIDEND', purpose: 'Dividend Rs 5', factor: 0.98 }), null);
});

test('only a jump from one close to the next open calls for a split or bonus check', () => {
  assert.equal(hasPriceGap([bar(0, 100), bar(1, 108), bar(2, 101)]), true, 'a gap down to 101 after 108');
  assert.equal(hasPriceGap([bar(0, 110), bar(1, 100)]), true, 'a 1:10 bonus');
  assert.equal(hasPriceGap([bar(0, 100), bar(1, 97), bar(2, 100)]), false);
  assert.equal(hasPriceGap([bar(0, 100)]), false);
});

test('an already adjusted series is left alone', () => {
  const flat = [bar(0, 100), bar(1, 101), bar(2, 100.5)];
  const { applied } = adjustBars(flat, [{ exDate: flat[2].date, type: 'BONUS', purpose: 'Bonus 1:1', factor: 0.5 }]);
  assert.equal(applied.length, 0);
});

test('live snapshot adds a candle only for a genuinely new session', () => {
  const last = bar(10, 100);
  const quote = { date: '2025-01-12', prevClose: 100, ltp: 104, open: 101, high: 105, low: 100, volume: 2500, valueCr: 0.02 };
  assert.equal(liveBar(quote, last).close, 104);
  assert.equal(liveBar({ ...quote, date: last.date }, last), null);
  assert.equal(liveBar({ ...quote, prevClose: 90 }, last), null);
  assert.equal(liveBar({ ...quote, volume: last.volume }, last), null, 'same session seen on a holiday');
  assert.equal(liveBar({ ...quote, open: last.open, high: last.high, low: last.low }, last), null);
});

test('reads both spellings of NSE quote fields and any turnover unit', () => {
  const a = normalizeQuote({ symbol: 'ABC', openPrice: 10, preClosePrice: 10, lastTradedPrice: 11, perChange: 10, volume: 1e7, fiftyTwoWeekHigh: 12 }, '2026-10-07T15:58:26.947Z');
  const b = normalizeQuote({ symbol: 'ABC', open: 10, preClose: 10, ltp: '11.00', trade_quantity: 1e7, turnover: 1100 });
  assert.equal(a.ltp, 11);
  assert.equal(a.date, '2026-10-07');
  assert.equal(b.changePct.toFixed(1), '10.0');
  assert.equal(b.valueCr, 11, 'lakh converted to crore');
  assert.equal(turnoverCr(1.1e8, 1e7, 11), 11, 'rupees converted to crore');
});

test('reads history and corporate action replies', () => {
  const bars = normalizeBars({ summary: {}, data: [{ date: '07-Sep-2026', close: '1,309.50', volume: 5, totalTradedValue: 10 }] });
  assert.deepEqual([bars[0].date, bars[0].close, bars[0].high], ['2026-09-07', 1309.5, 1309.5]);
  const actions = normalizeActions({ count: 1, actions: [{ exDate: '2026-01-02', actionType: 'BONUS', purpose: 'Bonus 1:1', adjustmentFactor: 0.5 }] });
  assert.equal(actions[0].factor, 0.5);
  assert.deepEqual(normalizeActions({ count: 0, actions: [] }), []);
});

test('fills the required arguments NSE expects, under whatever names it publishes', () => {
  const tool = { inputSchema: { properties: { symbol: { type: 'string' }, months: { type: 'integer' }, end_date: { type: 'string' } }, required: ['symbol', 'months', 'end_date'] } };
  assert.deepEqual(buildArgs(tool, { symbol: 'TCS', endDate: 'today' }), { symbol: 'TCS', end_date: 'today', months: 0 });
  const movers = { inputSchema: { properties: { n: { type: 'integer' }, direction: { enum: ['gainers', 'losers'] } } } };
  assert.deepEqual(buildArgs(movers, { count: 5, direction: 'gain' }), { n: 5, direction: 'gainers' });
});

test('tool errors inside a successful reply are still errors', () => {
  const reply = (t) => ({ content: [{ type: 'text', text: t }] });
  assert.throws(() => parseToolResult(reply('{"error":"Symbol not found"}')), /Symbol not found/);
  assert.equal(parseToolResult(reply('{"a":1}\n\nDisclaimer: educational use')).a, 1);
});

test('dates', () => {
  assert.equal(toIsoDate('2026-10-07 16:00:27'), '2026-10-07');
  assert.equal(istDate('2026-10-07T20:00:00Z'), '2026-10-08');
});

test('first pass keeps liquid stocks near their high or moving strongly', () => {
  const q = (symbol, extra) => ({ symbol, series: 'EQ', ltp: 100, valueCr: 20, high52: 200, changePct: 0, ...extra });
  const picked = prefilter(
    [q('FAR'), q('NEAR', { high52: 105 }), q('JUMP', { changePct: 6 }), q('THIN', { changePct: 6, valueCr: 0.1 })],
    cleanSettings(),
  );
  assert.deepEqual(picked.map((p) => p.symbol).sort(), ['JUMP', 'NEAR']);
});
