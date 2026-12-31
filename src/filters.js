import { CEILINGS } from '../shared/breakout.js';

export const DEFAULT_FILTERS = {
  ceiling: 'breakout',
  freshOnly: false,
  minVolRatio: 0,
  minPrice: '',
  maxPrice: '',
  minTurnover: '',
  minChange: '',
  maxRsi: '',
  maxBase: '',
  above50: false,
  above200: false,
  minScore: 0,
  watchedOnly: false,
};

export const LEVELS = [
  ['breakout', 'Any ceiling'],
  ['20', '20-day'],
  ['50', '50-day'],
  ['252', '52-week'],
  ['near', 'Within 2% below'],
  ['all', 'All scanned'],
];

export const PRESETS = [
  { name: 'Breakouts', filters: {} },
  { name: '52-week highs', filters: { ceiling: '252', minVolRatio: 1.5 } },
  { name: 'Volume surge', filters: { minVolRatio: 2 } },
  { name: 'Tight base', filters: { maxBase: '15', above50: true } },
  { name: 'About to break', filters: { ceiling: 'near', above50: true } },
  { name: 'Everything', filters: { ceiling: 'all' } },
];

export const SORTS = [
  ['score', 'Score'],
  ['volRatio', 'Volume surge'],
  ['changePct', 'Day change'],
  ['abovePct', 'Distance above ceiling'],
  ['turnoverCr', 'Turnover'],
  ['rsi14', 'RSI'],
  ['symbol', 'Symbol'],
];

export const presetFilters = (preset) => ({ ...DEFAULT_FILTERS, ...preset.filters });

export const sameFilters = (a, b) => Object.keys(DEFAULT_FILTERS).every((key) => String(a[key]) === String(b[key]));

export const activeCount = (filters) =>
  Object.keys(DEFAULT_FILTERS).filter((key) => String(filters[key]) !== String(DEFAULT_FILTERS[key])).length;

/** The ceiling worth showing for a stock: the longest one broken, else the nearest one above it. */
export function headline(stock) {
  const known = CEILINGS.map((c) => stock.ceilings[c.key] && { ...c, ...stock.ceilings[c.key] }).filter(Boolean);
  const broken = known.filter((c) => c.above);
  if (broken.length) return broken.at(-1);
  return known.sort((a, b) => b.pct - a.pct)[0] ?? null;
}

function matchesLevel(stock, level, freshOnly) {
  const list = Object.values(stock.ceilings).filter(Boolean);
  if (level === 'near') return list.some((c) => !c.above && c.pct >= -2);
  if (level === 'all') return !freshOnly || list.some((c) => c.fresh);
  if (level === 'breakout') return list.some((c) => c.above && (!freshOnly || c.fresh));
  const one = stock.ceilings[level];
  return Boolean(one?.above && (!freshOnly || one.fresh));
}

const given = (v) => v !== '' && v !== null && v !== undefined;

export function applyFilters(stocks, f, { query = '', watched = new Set() } = {}) {
  const q = query.trim().toUpperCase();
  // A search looks through everything scanned, whatever the filters say.
  if (q) return stocks.filter((s) => s.symbol.includes(q));
  return stocks.filter((s) =>
    matchesLevel(s, f.ceiling, f.freshOnly)
    && (!f.minVolRatio || s.volRatio >= f.minVolRatio)
    && (!given(f.minPrice) || s.close >= Number(f.minPrice))
    && (!given(f.maxPrice) || s.close <= Number(f.maxPrice))
    && (!given(f.minTurnover) || s.turnoverCr >= Number(f.minTurnover))
    && (!given(f.minChange) || s.changePct >= Number(f.minChange))
    && (!given(f.maxRsi) || (s.rsi14 ?? 0) <= Number(f.maxRsi))
    && (!given(f.maxBase) || s.baseDepthPct <= Number(f.maxBase))
    && (!f.above50 || s.above50)
    && (!f.above200 || s.above200)
    && (!f.minScore || s.score >= f.minScore)
    && (!f.watchedOnly || watched.has(s.symbol)));
}

// The quick scan has today's numbers only, so it has its own short list of screens.
export const QUICK_VIEWS = [
  ['new', 'New 52-week high', (s) => s.newHigh],
  ['near', 'Within 2% of high', (s) => s.from52wHighPct != null && s.from52wHighPct >= -2],
  ['up', 'Up 3% or more', (s) => s.changePct >= 3],
  ['all', 'Everything', () => true],
];

export const QUICK_SORTS = [
  ['changePct', 'Day change'],
  ['from52wHighPct', 'Closest to 52-week high'],
  ['turnoverCr', 'Turnover'],
  ['volume', 'Volume'],
  ['symbol', 'Symbol'],
];

export const DEFAULT_QUICK = { view: 'new', key: 'changePct', dir: 'desc', minPrice: '', maxPrice: '', minTurnover: '' };

export function applyQuick(stocks, f, { query = '' } = {}) {
  const q = query.trim().toUpperCase();
  if (q) return stocks.filter((s) => s.symbol.includes(q));
  const [, , matches] = QUICK_VIEWS.find(([id]) => id === f.view) ?? QUICK_VIEWS[0];
  return stocks.filter((s) =>
    matches(s)
    && (!given(f.minPrice) || s.close >= Number(f.minPrice))
    && (!given(f.maxPrice) || s.close <= Number(f.maxPrice))
    && (!given(f.minTurnover) || s.turnoverCr >= Number(f.minTurnover)));
}

// The Bullish and Bearish tabs.
export const DEFAULT_PATTERN_FILTERS = { types: [], status: 'all', volume: false, sort: 'newest', minPrice: '', maxPrice: '', minTurnover: '' };

export const PATTERN_SORTS = [
  ['newest', 'Newest', (r) => r.age],
  ['near', 'Closest to the level', (r) => Math.abs(r.distancePct)],
  ['volume', 'Volume surge', (r) => -(r.volRatio ?? 0)],
  ['turnover', 'Turnover', (r) => -r.turnoverCr],
  ['change', 'Day change', (r) => -(r.changePct ?? 0)],
  ['symbol', 'Symbol', () => 0],
];

// Volume on the day of the break, or on the signal day for a candle pattern.
export const PATTERN_VOLUME = 1.5;

export function applyPatterns(rows, f, { query = '' } = {}) {
  const q = query.trim().toUpperCase();
  if (q) return rows.filter((r) => r.symbol.includes(q));
  return rows.filter((r) =>
    (!f.types.length || f.types.includes(r.id))
    && (f.status === 'all' || r.status === f.status)
    && (!f.volume || r.volRatio >= PATTERN_VOLUME)
    && (!given(f.minPrice) || r.close >= Number(f.minPrice))
    && (!given(f.maxPrice) || r.close <= Number(f.maxPrice))
    && (!given(f.minTurnover) || r.turnoverCr >= Number(f.minTurnover)));
}

export function sortPatterns(rows, sort) {
  const [, , read] = PATTERN_SORTS.find(([id]) => id === sort) ?? PATTERN_SORTS[0];
  return [...rows].sort((a, b) => read(a) - read(b) || a.symbol.localeCompare(b.symbol) || a.id.localeCompare(b.id));
}

export function sortStocks(stocks, { key, dir }) {
  const sign = dir === 'asc' ? 1 : -1;
  const read = key === 'abovePct' ? (s) => headline(s)?.pct : (s) => s[key];
  return [...stocks].sort((a, b) => {
    const x = read(a);
    const y = read(b);
    if (x == null || y == null) return (x == null) - (y == null);
    const order = typeof x === 'string' ? x.localeCompare(y) : x - y;
    return order * sign || a.symbol.localeCompare(b.symbol);
  });
}
