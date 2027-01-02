// What can be put on a stock's chart, and the numbers behind each one.
import { bollingerSeries, emaSeries, macdSeries, rsiSeries, smaSeries, supertrendSeries } from '../shared/indicators.js';

export const LINE_COLOURS = 4; // the average lines and bands that can be told apart at a glance

const candles = (min, max) => ({ key: 'n', label: 'Candles', min, max });

/** `once`: only one of it. `colour`: takes a line colour. `lower`: gets its own strip under the price. */
export const INDICATORS = [
  {
    type: 'levels',
    name: 'Support and resistance',
    about: 'Lines at prices where the stock turned before.',
    once: true,
    params: [
      { key: 'perSide', label: 'Lines above and below', min: 1, max: 5 },
      { key: 'swing', label: 'Swing size (0 = auto)', min: 0, max: 20 },
    ],
    defaults: { perSide: 3, swing: 0 },
  },
  { type: 'sma', name: 'Moving average', about: 'The average close of the last candles.', colour: true, params: [candles(2, 400)], defaults: { n: 20 } },
  { type: 'ema', name: 'Exponential average', about: 'An average that gives recent candles more weight.', colour: true, params: [candles(2, 400)], defaults: { n: 20 } },
  {
    type: 'bollinger',
    name: 'Bollinger Bands',
    about: 'How far the price usually strays from its average.',
    colour: true,
    once: true,
    params: [candles(5, 200), { key: 'k', label: 'Width', min: 1, max: 4, step: 0.5 }],
    defaults: { n: 20, k: 2 },
  },
  {
    type: 'supertrend',
    name: 'Supertrend',
    about: 'A trailing line: under the price while it rises, over it while it falls.',
    once: true,
    params: [candles(2, 100), { key: 'k', label: 'Multiplier', min: 1, max: 8, step: 0.5 }],
    defaults: { n: 10, k: 3 },
  },
  { type: 'volume', name: 'Volume', about: 'Shares traded in each candle.', once: true, lower: true, params: [], defaults: {} },
  { type: 'rsi', name: 'RSI', about: 'Strength of recent moves, 0 to 100. Above 70 is high, below 30 is low.', once: true, lower: true, params: [candles(2, 100)], defaults: { n: 14 } },
  {
    type: 'macd',
    name: 'MACD',
    about: 'The gap between a fast and a slow average, and its trend.',
    once: true,
    lower: true,
    params: [{ key: 'fast', label: 'Fast', min: 2, max: 100 }, { key: 'slow', label: 'Slow', min: 3, max: 200 }, { key: 'signal', label: 'Signal', min: 2, max: 100 }],
    defaults: { fast: 12, slow: 26, signal: 9 },
  },
];

export const INDICATOR = Object.fromEntries(INDICATORS.map((i) => [i.type, i]));

export const DEFAULT_ITEMS = [
  { id: 'levels', type: 'levels', params: { perSide: 3, swing: 0 } },
  { id: 'sma50', type: 'sma', params: { n: 50 }, colour: 0 },
  { id: 'sma200', type: 'sma', params: { n: 200 }, colour: 1 },
  { id: 'volume', type: 'volume', params: {} },
];

function freeColour(items) {
  const used = new Set(items.map((i) => i.colour));
  return Array.from({ length: LINE_COLOURS }, (_, c) => c).find((c) => !used.has(c)) ?? null;
}

/** Why this cannot be added right now, or null if it can. */
export function cannotAdd(items, type) {
  const info = INDICATOR[type];
  if (info.once && items.some((i) => i.type === type)) return 'Already on the chart.';
  if (info.colour && freeColour(items) === null) return `${LINE_COLOURS} lines at most. Remove one first.`;
  return null;
}

export function addItem(items, type) {
  if (cannotAdd(items, type)) return items;
  const info = INDICATOR[type];
  const params = { ...info.defaults };
  // A second average starts at a length that is not on the chart yet.
  if (type === 'sma' || type === 'ema') params.n = [20, 50, 200, 100, 9].find((n) => !items.some((i) => i.type === type && i.params.n === n)) ?? 20;
  const id = `${type}-${Date.now().toString(36)}-${items.length}`;
  return [...items, info.colour ? { id, type, params, colour: freeColour(items) } : { id, type, params }];
}

/** A saved list is trusted only as far as it makes sense. */
export function cleanItems(saved) {
  if (!Array.isArray(saved)) return DEFAULT_ITEMS;
  return saved.reduce((items, item) => {
    const info = INDICATOR[item?.type];
    if (!info || cannotAdd(items, item.type) || items.some((i) => i.id === item.id)) return items;
    const params = Object.fromEntries(info.params.map(({ key, min, max, step }) => {
      const value = Number(item.params?.[key] ?? info.defaults[key]);
      const usable = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : info.defaults[key];
      return [key, step ? usable : Math.round(usable)];
    }));
    const clean = { id: String(item.id), type: item.type, params };
    if (info.colour) clean.colour = items.some((i) => i.colour === item.colour) || !(item.colour >= 0 && item.colour < LINE_COLOURS) ? freeColour(items) : item.colour;
    return [...items, clean];
  }, []);
}

/** One value for every candle (null where there is not enough before it). */
export function compute({ type, params }, bars) {
  const closes = () => bars.map((b) => b.close);
  if (type === 'sma') return smaSeries(closes(), params.n);
  if (type === 'ema') return emaSeries(closes(), params.n);
  if (type === 'bollinger') return bollingerSeries(closes(), params.n, params.k);
  if (type === 'supertrend') return supertrendSeries(bars, params.n, params.k);
  if (type === 'rsi') return rsiSeries(closes(), params.n);
  if (type === 'macd') return macdSeries(closes(), params.fast, params.slow, params.signal);
  return null;
}

/** How many candles it takes before the first value appears. */
export function candlesNeeded({ type, params }) {
  if (type === 'sma' || type === 'ema' || type === 'bollinger') return params.n;
  if (type === 'supertrend' || type === 'rsi') return params.n + 1;
  if (type === 'macd') return params.slow + params.signal - 1;
  return 0;
}

export function title({ type, params }) {
  const { n, k, fast, slow, signal } = params;
  return {
    sma: `SMA ${n}`,
    ema: `EMA ${n}`,
    bollinger: `Bands ${n}, ${k}`,
    supertrend: `Supertrend ${n}, ${k}`,
    rsi: `RSI ${n}`,
    macd: `MACD ${fast}, ${slow}, ${signal}`,
  }[type] ?? INDICATOR[type].name;
}

/** The colour mark that stands for it, in the list and beside its value. */
export const keyClass = (item) => `key ${INDICATOR[item.type].colour ? `c${item.colour}` : item.type}`;
