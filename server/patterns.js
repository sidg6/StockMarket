// The Bullish and Bearish tabs: patterns in whatever price history is saved. Nothing here asks NSE.

import { findPatterns } from '../shared/patterns.js';
import { mapLimit } from './limiter.js';
import { cleanSettings, mostTraded, PATTERN_COUNTS } from './scanner.js';
import { STORE_READS } from './store.js';

const CALLS_PER_NEW_STOCK = 4; // a year of history comes three months at a time
const MARKET_LIST_CALLS = 37;

/** The newest of the saved scans of any kind: it says which day is current. */
export async function latestOfAll(store) {
  const scans = await Promise.all([store.latestScan(), store.getQuick(), store.getPatternScan()]);
  return scans.filter(Boolean).sort((a, b) => b.generatedAt.localeCompare(a.generatedAt))[0] ?? null;
}

/** Closing prices over the pattern, thinned to what a thumbnail can show. */
function thumbnail(bars, start) {
  const at = bars.findIndex((b) => b.date >= start);
  const closes = bars.slice(Math.max(0, Math.min(at - 5, bars.length - 30))).map((b) => b.close);
  const step = Math.max(1, Math.ceil(closes.length / 60));
  return closes.filter((_, i) => (closes.length - 1 - i) % step === 0).map((v) => Math.round(v * 100) / 100);
}

function read(record, bars, live, quote) {
  const last = bars.at(-1);
  const previous = bars.at(-2);
  const stock = {
    symbol: record.symbol,
    series: quote?.series ?? 'EQ',
    close: last.close,
    changePct: previous ? (last.close / previous.close - 1) * 100 : null,
    turnoverCr: (last.value ?? last.close * last.volume) / 1e7,
    priceDate: last.date,
    live,
  };
  const rows = findPatterns(bars).map(({ points, lines, ...found }) => ({ ...stock, ...found, spark: thumbnail(bars, found.start) }));
  return { lastDate: last.date, rows };
}

export function createPatternReport({ store, scanner, nse, config }) {
  const seen = new Map(); // symbol -> what was found, until its prices change

  return async function report() {
    const [latest, lastRun, saved, settings] = await Promise.all([
      latestOfAll(store), store.getPatternScan(), store.symbols(), store.getSettings().then(cleanSettings),
    ]);
    const quotes = scanner.quotes.size || !latest
      ? scanner.quotes
      : new Map((await store.getMarket(latest.date)).map((q) => [q.symbol, q]));
    const tradingDate = [latest?.tradingDate, scanner.tradingDate].filter(Boolean).sort().at(-1) ?? null;

    const rows = [];
    let checked = 0;
    let stale = 0;
    const records = await mapLimit(saved, STORE_READS, (symbol) => store.getSymbol(symbol));
    for (const [i, symbol] of saved.entries()) {
      const record = records[i];
      if (!record?.bars.length) continue;
      const quote = quotes.get(symbol);
      const key = [record.bars.length, record.bars.at(-1).date, record.actionsAt, quote?.date, quote?.ltp, quote?.volume].join('|');
      let entry = seen.get(symbol);
      if (entry?.key !== key) {
        const { bars, live } = scanner.series(record, quote);
        entry = { key, ...read(record, bars, live, quote) };
        seen.set(symbol, entry);
      }
      // Patterns in last week's prices would mislead, so they are left out until updated.
      if (tradingDate && entry.lastDate < tradingDate) stale++;
      else {
        checked++;
        rows.push(...entry.rows);
      }
    }

    // What the download button would cost, so the wait is no surprise.
    const have = new Set(saved);
    const perCall = nse.stats.requests ? nse.stats.ms / nse.stats.requests / 1000 : 1;
    const pace = Math.max(perCall / config.concurrency, config.demo ? 0 : config.gapMs / 1000);
    const plan = quotes.size
      ? Object.fromEntries(PATTERN_COUNTS.map((count) => {
        const wanted = mostTraded([...quotes.values()], settings, count);
        const missing = wanted.filter((s) => !have.has(s)).length;
        const calls = MARKET_LIST_CALLS + missing * CALLS_PER_NEW_STOCK + Math.ceil((wanted.length - missing) / 50);
        return [count, { missing, seconds: Math.round(calls * pace) }];
      }))
      : null;

    return { rows, checked, stale, tradingDate, lastRun, plan };
  };
}
