import { adjustBars } from '../shared/adjust.js';
import { analyze, MIN_SESSIONS, SYMBOL_RE } from '../shared/breakout.js';
import { daysBetween, monthsBefore, todayIst } from './dates.js';
import { recentSignalSymbols } from './history.js';
import { mapLimit } from './limiter.js';

export const DEFAULT_SETTINGS = {
  minPrice: 50,
  minTurnoverCr: 5,
  near52wPct: 10,
  minDayGainPct: 3,
  maxCandidates: 150,
  includeBE: false,
  extraSymbols: [],
};

const clamp = (v, min, max, fallback) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.min(max, Math.max(min, Number(v))) : fallback);

export function cleanSettings(input = {}) {
  const d = DEFAULT_SETTINGS;
  const extra = Array.isArray(input.extraSymbols) ? input.extraSymbols : [];
  return {
    minPrice: clamp(input.minPrice, 0, 100000, d.minPrice),
    minTurnoverCr: clamp(input.minTurnoverCr, 0, 10000, d.minTurnoverCr),
    near52wPct: clamp(input.near52wPct, 0, 100, d.near52wPct),
    minDayGainPct: clamp(input.minDayGainPct, 0, 40, d.minDayGainPct),
    maxCandidates: clamp(input.maxCandidates, 10, 500, d.maxCandidates),
    includeBE: Boolean(input.includeBE),
    extraSymbols: [...new Set(extra.map((s) => String(s).trim().toUpperCase()).filter((s) => SYMBOL_RE.test(s)))].slice(0, 200),
  };
}

/** Cheap first pass on the whole market, so price history is only fetched for likely setups. */
export function prefilter(quotes, settings, { fromLeaders = false } = {}) {
  return quotes
    .filter((q) => q.series === 'EQ' || (settings.includeBE && q.series === 'BE'))
    .filter((q) => q.ltp >= settings.minPrice && (q.valueCr ?? 0) >= settings.minTurnoverCr)
    .filter((q) => fromLeaders
      || (q.high52 && q.ltp >= q.high52 * (1 - settings.near52wPct / 100))
      || q.changePct >= settings.minDayGainPct)
    .map((q) => ({ q, rank: (q.high52 ? q.ltp / q.high52 : 0.8) + Math.min(Math.max(q.changePct ?? 0, 0), 20) / 100 }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, settings.maxCandidates)
    .map(({ q }) => q);
}

/** Today's candle from the live snapshot, only if it is a later session than the stored history. */
export function liveBar(quote, last) {
  if (!quote?.date || !last || quote.date <= last.date) return null;
  if (!quote.prevClose || Math.abs(quote.prevClose / last.close - 1) > 0.005) return null;
  if (!(quote.volume > 0) || quote.volume === last.volume) return null;
  const same = (a, b) => Math.abs(a - b) < 0.005;
  if (same(quote.open, last.open) && same(quote.high, last.high) && same(quote.low, last.low)) return null;
  const open = quote.open || quote.ltp;
  return {
    date: quote.date,
    open,
    high: Math.max(quote.high || 0, open, quote.ltp),
    low: Math.min(quote.low || open, open, quote.ltp),
    close: quote.ltp,
    prevClose: quote.prevClose,
    volume: quote.volume,
    value: quote.valueCr * 1e7,
    live: true,
  };
}

export class Scanner {
  progress = { running: false, phase: '', done: 0, total: 0, error: null, finishedAt: null };

  constructor({ nse, store, config }) {
    this.nse = nse;
    this.store = store;
    this.config = config;
  }

  #phase(phase, done = 0, total = 0) {
    Object.assign(this.progress, { phase, done, total });
  }

  /** Starts a scan in the background. Returns false if one is already running. */
  start(overrides) {
    if (this.progress.running) return false;
    this.progress = { running: true, phase: 'Starting', done: 0, total: 0, error: null, finishedAt: null };
    this.current = this.run(overrides)
      .catch((err) => {
        this.progress.error = err.message;
        console.error(`Scan failed: ${err.message}`);
      })
      .finally(() => {
        this.progress.running = false;
        this.progress.finishedAt = new Date().toISOString();
      });
    return true;
  }

  async run(overrides = {}) {
    const settings = cleanSettings({ ...(await this.store.getSettings()), ...overrides });
    const warnings = [];

    this.#phase('Checking the latest trading day');
    const breadth = await this.nse.breadth();
    await this.store.putBreadth(breadth);
    const tradingDate = breadth.date;

    this.#phase('Reading the market list');
    let quotes = [];
    let fromLeaders = false;
    try {
      const list = await this.nse.allEquities((done, total) => this.#phase('Reading the market list', done, total));
      quotes = list.rows;
      if (!list.complete) warnings.push('NSE did not return the complete market list, so some stocks may be missing.');
    } catch (err) {
      warnings.push(`Live market list unavailable (${err.message}).`);
    }
    if (!quotes.length) {
      fromLeaders = true;
      warnings.push('Scanned only the day’s top stocks by value and gain, from end-of-day data.');
      quotes = await this.nse.leaders(tradingDate);
    }

    const candidates = prefilter(quotes, settings, { fromLeaders });
    const symbols = [...new Set([
      ...candidates.map((q) => q.symbol),
      ...settings.extraSymbols,
      ...(await this.store.getWatchlist()),
      ...(await recentSignalSymbols(this.store)),
    ])];
    const quoteOf = new Map(quotes.map((q) => [q.symbol, q]));

    const errors = [];
    let done = 0;
    this.#phase('Reading price history', 0, symbols.length);
    const results = await mapLimit(symbols, this.config.concurrency, async (symbol) => {
      try {
        return await this.analyzeSymbol(symbol, tradingDate, quoteOf.get(symbol));
      } catch (err) {
        errors.push({ symbol, message: err.message });
        return null;
      } finally {
        this.#phase('Reading price history', ++done, symbols.length);
      }
    });

    const stocks = results.filter(Boolean);
    if (!stocks.length) {
      throw new Error(errors.length ? `No stock could be analysed. ${errors[0].symbol}: ${errors[0].message}` : 'No stock passed the first filter. Loosen the scan settings on the Data tab.');
    }
    const date = stocks.reduce((max, s) => (s.date > max ? s.date : max), tradingDate);
    const snapshot = {
      date,
      tradingDate,
      generatedAt: new Date().toISOString(),
      intraday: stocks.some((s) => s.live),
      universeSize: quotes.length,
      settings,
      warnings,
      errors: errors.slice(0, 50),
      failed: errors.length,
      stocks,
    };
    await this.store.putScan(snapshot);
    if (!fromLeaders) await this.store.putMarket(date, quotes);
    return snapshot;
  }

  /** Stored history for a symbol, topped up with only what is missing. */
  async loadSymbol(symbol, tradingDate) {
    const record = (await this.store.getSymbol(symbol)) ?? { symbol, bars: [], actions: [], actionsAt: null, checked: null };
    let fresh = [];

    if (record.checked !== tradingDate) {
      const last = record.bars.at(-1);
      if (!last || last.date < tradingDate) {
        const since = last?.date ?? monthsBefore(tradingDate, this.config.historyMonths);
        fresh = await this.nse.history(symbol, { since });
        const merged = new Map([...record.bars, ...fresh].map((b) => [b.date, b]));
        record.bars = [...merged.values()].sort((a, b) => a.date.localeCompare(b.date));
      }
      record.checked = tradingDate;
    } else if (record.actionsAt) {
      return record;
    }

    const sharpFall = fresh.some((b, i) => i > 0 && b.close / fresh[i - 1].close < 0.88);
    const stale = !record.actionsAt || daysBetween(record.actionsAt, todayIst()) >= 7;
    if (stale || sharpFall) {
      try {
        record.actions = await this.nse.corporateActions(symbol);
        record.actionsAt = todayIst();
      } catch (err) {
        record.actionsAt = null;
        console.warn(`Corporate actions for ${symbol}: ${err.message}`);
      }
    }
    await this.store.putSymbol(symbol, record);
    return record;
  }

  /** History plus today's live candle, adjusted for splits and bonuses. */
  series(record, quote) {
    const live = liveBar(quote, record.bars.at(-1));
    const result = adjustBars(live ? [...record.bars, live] : record.bars, record.actions);
    if (!record.actionsAt) result.warnings.push('Splits and bonuses could not be checked for this stock.');
    return { ...result, live: Boolean(live) };
  }

  async analyzeSymbol(symbol, tradingDate, quote) {
    const record = await this.loadSymbol(symbol, tradingDate);
    const { bars, warnings, applied, live } = this.series(record, quote);
    const metrics = analyze(bars);
    if (!metrics) throw new Error(`Fewer than ${MIN_SESSIONS} sessions of history`);
    return { symbol, series: quote?.series ?? 'EQ', live, adjusted: applied.length > 0, warnings, ...metrics };
  }
}
