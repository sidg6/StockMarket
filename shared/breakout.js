import { atrPct, mean, rsi, sma } from './indicators.js';

export const SYMBOL_RE = /^[A-Z0-9][A-Z0-9&-]{0,19}$/;

export const CEILINGS = [
  { key: '20', label: '20-day', sessions: 20, minSessions: 20 },
  { key: '50', label: '50-day', sessions: 50, minSessions: 50 },
  { key: '252', label: '52-week', sessions: 250, minSessions: 200 },
];

export const MIN_SESSIONS = 21;

/** Highest high of the sessions BEFORE bar i. That level is the "ceiling" to break. */
export function ceilingAt(bars, i, { sessions, minSessions }) {
  const start = Math.max(0, i - sessions);
  if (i - start < minSessions) return null;
  let level = 0;
  for (let k = start; k < i; k++) level = Math.max(level, bars[k].high);
  return level;
}

const change = (now, then) => (then ? (now / then - 1) * 100 : null);

export function analyze(bars) {
  if (bars.length < MIN_SESSIONS) return null;
  const i = bars.length - 1;
  const last = bars[i];
  const prev = bars[i - 1];
  const closes = bars.map((b) => b.close);
  const base = bars.slice(i - 20, i);
  const year = bars.slice(-250);
  const avgVol20 = mean(base.map((b) => b.volume));

  const ceilings = {};
  for (const c of CEILINGS) {
    const level = ceilingAt(bars, i, c);
    if (level === null) {
      ceilings[c.key] = null;
      continue;
    }
    const before = ceilingAt(bars, i - 1, c);
    const above = last.close > level;
    ceilings[c.key] = {
      level,
      above,
      pct: change(last.close, level),
      // fresh: yesterday had not already closed above its own ceiling
      fresh: above && !(before !== null && prev.close > before),
    };
  }

  const baseHigh = Math.max(...base.map((b) => b.high));
  const baseLow = Math.min(...base.map((b) => b.low));
  const range = last.high - last.low;
  const sma20 = sma(closes, 20);
  const sma50 = sma(closes, 50);
  const sma200 = sma(closes, 200);
  const high52 = Math.max(...year.map((b) => b.high));

  const metrics = {
    date: last.date,
    open: last.open,
    high: last.high,
    low: last.low,
    close: last.close,
    changePct: change(last.close, prev.close),
    volume: last.volume,
    avgVol20,
    volRatio: avgVol20 ? last.volume / avgVol20 : null,
    turnoverCr: (last.value ?? last.close * last.volume) / 1e7,
    ceilings,
    sma20,
    sma50,
    sma200,
    above50: sma50 !== null && last.close > sma50,
    above200: sma200 !== null && last.close > sma200,
    rsi14: rsi(closes),
    atrPct: atrPct(bars),
    baseDepthPct: ((baseHigh - baseLow) / baseHigh) * 100,
    closePosition: range > 0 ? (last.close - last.low) / range : 0.5,
    high52,
    low52: Math.min(...year.map((b) => b.low)),
    from52wHighPct: change(last.close, high52),
    ret1m: change(last.close, bars[i - 21]?.close),
    ret3m: change(last.close, bars[i - 63]?.close),
    spark: closes.slice(-60).map((v) => Math.round(v * 100) / 100),
    sessions: bars.length,
  };
  metrics.scoreParts = scoreParts(metrics);
  metrics.score = Math.max(0, Math.min(100, Math.round(metrics.scoreParts.reduce((s, p) => s + p[1], 0))));
  return metrics;
}

/** A transparent 0–100 heuristic. It ranks setups; it does not predict returns. */
export function scoreParts(m) {
  const c = m.ceilings;
  let level = 0;
  if (c['252']?.above) level = 35;
  else if (c['50']?.above) level = 25;
  else if (c['20']?.above) level = 15;
  else if (Object.values(c).some((x) => x && x.pct >= -2)) level = 8;

  const base = m.baseDepthPct <= 10 ? 10 : m.baseDepthPct <= 15 ? 7 : m.baseDepthPct <= 25 ? 3 : 0;
  const parts = [
    ['Ceiling broken', level],
    ['Volume', (Math.min(m.volRatio ?? 0, 3) / 3) * 25],
    ['Trend', (m.above50 ? 10 : 0) + (m.above200 ? 10 : 0)],
    ['Close near day high', m.closePosition * 10],
    ['Tight base', base],
  ];
  if (m.rsi14 > 80) parts.push(['Overheated (RSI above 80)', -5]);
  return parts;
}
