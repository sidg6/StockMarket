// Looks back at saved scans and measures what happened after each breakout.
import { adjustBars } from '../shared/adjust.js';
import { CEILINGS } from '../shared/breakout.js';
import { mapLimit } from './limiter.js';
import { STORE_READS } from './store.js';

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

/** What a saved scan signalled. Only this is kept, because whole scans are large. */
function signalsIn(date, scan) {
  const signals = (scan?.stocks ?? []).flatMap((stock) => {
    const ceiling = signalOf(stock);
    return ceiling ? [{ stock, ceiling }] : [];
  });
  return { date, intraday: scan?.intraday, signals };
}

/** Saved prices of the stocks signalled, read several at a time: hosted storage takes a round trip for each. */
async function pricesFor(store, days) {
  const symbols = [...new Set(days.flatMap((day) => day.signals.map(({ stock }) => stock.symbol)))];
  const series = await mapLimit(symbols, STORE_READS, async (symbol) => {
    const record = await store.getSymbol(symbol);
    return record && { raw: record.bars, adjusted: adjustBars(record.bars, record.actions).bars };
  });
  return new Map(symbols.map((symbol, i) => [symbol, series[i]]));
}

function outcome(series, stock, scanDate) {
  if (!series) return {};
  const at = series.raw.findLastIndex((b) => b.date <= scanDate);
  const last = series.adjusted.at(-1);
  if (at < 0 || !last || last.date <= scanDate) return {};
  // Restate the signal price if a split or bonus happened afterwards.
  const restated = stock.close * (series.adjusted[at].close / series.raw[at].close);
  return { latestClose: last.close, latestDate: last.date, returnPct: (last.close / restated - 1) * 100 };
}

function measure({ date, intraday, signals }, prices) {
  const rows = signals.map(({ stock, ceiling }) => ({
    symbol: stock.symbol,
    ceiling: ceiling.label,
    volRatio: stock.volRatio,
    score: stock.score,
    signalClose: stock.close,
    ...outcome(prices.get(stock.symbol), stock, date),
  }));
  const returns = rows.map((r) => r.returnPct).filter((v) => v != null).sort((a, b) => a - b);
  const mid = returns.length >> 1;
  return {
    date,
    intraday,
    signals: rows.length,
    measured: returns.length,
    rising: returns.filter((v) => v > 0).length,
    medianPct: returns.length ? (returns.length % 2 ? returns[mid] : (returns[mid - 1] + returns[mid]) / 2) : null,
    rows: rows.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)),
  };
}

export async function scanOutcome(store, date) {
  const scan = await store.getScan(date);
  if (!scan) return null;
  const day = signalsIn(date, scan);
  return measure(day, await pricesFor(store, [day]));
}

export async function historySummary(store, limit = 60) {
  const dates = (await store.scanDates()).slice(0, limit);
  const days = await mapLimit(dates, STORE_READS, async (date) => signalsIn(date, await store.getScan(date)));
  const prices = await pricesFor(store, days);
  return days.map((day) => {
    const { rows, ...summary } = measure(day, prices);
    return summary;
  });
}
