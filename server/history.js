// Looks back at saved scans and measures what happened after each breakout.
import { adjustBars } from '../shared/adjust.js';
import { CEILINGS } from '../shared/breakout.js';

export const SIGNAL_MIN_VOLUME = 1.5;

/** A tracked signal: closed above at least one ceiling on 1.5× average volume. */
export function signalOf(stock) {
  const broken = CEILINGS.filter((c) => stock.ceilings?.[c.key]?.above);
  return broken.length && stock.volRatio >= SIGNAL_MIN_VOLUME ? broken.at(-1) : null;
}

/** Symbols with a recent signal stay in the scan so their results keep updating. */
export async function recentSignalSymbols(store, days = 20) {
  const symbols = new Set();
  for (const date of (await store.scanDates()).slice(0, days)) {
    const scan = await store.getScan(date);
    for (const stock of scan?.stocks ?? []) if (signalOf(stock)) symbols.add(stock.symbol);
  }
  return [...symbols];
}

async function outcome(store, stock, scanDate, cache) {
  if (!cache.has(stock.symbol)) {
    const record = await store.getSymbol(stock.symbol);
    cache.set(stock.symbol, record && { raw: record.bars, adjusted: adjustBars(record.bars, record.actions).bars });
  }
  const series = cache.get(stock.symbol);
  if (!series) return {};
  const at = series.raw.findLastIndex((b) => b.date <= scanDate);
  const last = series.adjusted.at(-1);
  if (at < 0 || !last || last.date <= scanDate) return {};
  // Restate the signal price if a split or bonus happened afterwards.
  const restated = stock.close * (series.adjusted[at].close / series.raw[at].close);
  return { latestClose: last.close, latestDate: last.date, returnPct: (last.close / restated - 1) * 100 };
}

export async function scanOutcome(store, date, cache = new Map()) {
  const scan = await store.getScan(date);
  if (!scan) return null;
  const rows = [];
  for (const stock of scan.stocks) {
    const ceiling = signalOf(stock);
    if (!ceiling) continue;
    rows.push({
      symbol: stock.symbol,
      ceiling: ceiling.label,
      volRatio: stock.volRatio,
      score: stock.score,
      signalClose: stock.close,
      ...(await outcome(store, stock, date, cache)),
    });
  }
  const returns = rows.map((r) => r.returnPct).filter((v) => v != null).sort((a, b) => a - b);
  const mid = returns.length >> 1;
  return {
    date,
    intraday: scan.intraday,
    signals: rows.length,
    measured: returns.length,
    rising: returns.filter((v) => v > 0).length,
    medianPct: returns.length ? (returns.length % 2 ? returns[mid] : (returns[mid - 1] + returns[mid]) / 2) : null,
    rows: rows.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)),
  };
}

export async function historySummary(store, limit = 60) {
  const cache = new Map();
  const out = [];
  for (const date of (await store.scanDates()).slice(0, limit)) {
    const { rows, ...summary } = await scanOutcome(store, date, cache);
    out.push(summary);
  }
  return out;
}
