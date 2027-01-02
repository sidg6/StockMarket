import { adjustBars, hasPriceGap } from '../shared/adjust.js';
import { analyze, MIN_SESSIONS, SYMBOL_RE } from '../shared/breakout.js';
import { daysBetween, monthsBefore, todayIst } from './dates.js';
import { recentSignalSymbols } from './history.js';
import { mapLimit } from './limiter.js';
import { STORE_READS } from './store.js';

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

export const PATTERN_COUNTS = [100, 200, 500];
export const CHART_MONTHS = 60; // how far back the week and month charts go; NSE keeps about five years

/**
 * The stocks the pattern screens look through. Turnover says nothing about direction,
 * so rising and falling stocks get the same chance.
 */
export function mostTraded(quotes, settings, count) {
  return quotes
    .filter((q) => q.series === 'EQ' || (settings.includeBE && q.series === 'BE'))
    .filter((q) => q.ltp >= settings.minPrice)
    .sort((a, b) => (b.valueCr ?? 0) - (a.valueCr ?? 0))
    .slice(0, count)
    .map((q) => q.symbol);
}

/** One row of the quick scan: only what the live market list says about a stock today. */
export function quickRow(q) {
  return {
    symbol: q.symbol,
    series: q.series,
    close: q.ltp,
    changePct: q.changePct,
    volume: q.volume,
    turnoverCr: q.valueCr,
    high52: q.high52,
    from52wHighPct: q.high52 ? (q.ltp / q.high52 - 1) * 100 : null,
    newHigh: Boolean(q.high52 && q.high >= q.high52), // today's high is the highest of the year
  };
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

const outOfTime = (left) => `The scan reached the time limit with ${left} stocks left. Scan again to finish: what was downloaded is kept.`;
const duration = (ms) => (ms < 60000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);
const idle = { phase: '', done: 0, total: 0, secondsLeft: null, error: null, finishedAt: null };

export class Scanner {
  progress = { running: false, ...idle };
  partial = null; // the scan in progress, so results can be shown before it finishes
  quotes = new Map(); // live quotes used by the scan in progress
  tradingDate = null; // the latest trading day, as of the last scan in this run of the server
  deadline = Infinity; // set where the host stops long jobs, so a scan can finish cleanly first
  #phaseStarted = 0;

  constructor({ nse, store, config }) {
    this.nse = nse;
    this.store = store;
    this.config = config;
  }

  #phase(phase, done = 0, total = 0) {
    if (phase !== this.progress.phase) this.#phaseStarted = Date.now();
    const secondsLeft = phase === 'Reading price history' && done >= 5
      ? Math.round(((Date.now() - this.#phaseStarted) / done) * (total - done) / 1000)
      : null;
    Object.assign(this.progress, { phase, done, total, secondsLeft });
  }

  /** Starts a 'quick', 'full' or 'patterns' scan in the background. Returns false if one is already running. */
  start(mode = 'full', { count = PATTERN_COUNTS[0] } = {}) {
    if (this.progress.running) return false;
    this.progress = { running: true, ...idle, mode, phase: 'Starting' };
    const started = Date.now();
    const before = { ...this.nse.stats };
    const scan = { quick: () => this.runQuick(), patterns: () => this.runPatterns(count), full: () => this.run() }[mode];
    this.current = scan()
      .catch((err) => {
        this.progress.error = err.message;
        console.error(`Scan failed: ${err.message}`);
      })
      .finally(() => {
        this.partial = null;
        this.progress.running = false;
        this.progress.finishedAt = new Date().toISOString();
        const requests = this.nse.stats.requests - before.requests;
        const each = requests ? (this.nse.stats.ms - before.ms) / requests / 1000 : 0;
        console.log(`Scan took ${duration(Date.now() - started)}: ${requests} requests to NSE, ${each.toFixed(1)} s each on average.`);
      });
    return true;
  }

  /** The latest trading day and today's prices for the whole market. */
  async #readMarket() {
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
    this.quotes = new Map(quotes.map((q) => [q.symbol, q]));
    this.tradingDate = tradingDate;
    return { tradingDate, quotes, fromLeaders, warnings };
  }

  /** A first look from the market list alone. No price history, so no requests for each stock. */
  async runQuick() {
    const settings = cleanSettings(await this.store.getSettings());
    const { tradingDate, quotes, fromLeaders, warnings } = await this.#readMarket();

    // Every likely stock is listed: with nothing to download for each, there is no need to cap the number.
    const likely = prefilter(quotes, { ...settings, maxCandidates: Infinity }, { fromLeaders });
    const always = [...settings.extraSymbols, ...(await this.store.getWatchlist())].map((s) => this.quotes.get(s)).filter(Boolean);
    const stocks = [...new Set([...likely, ...always])].map(quickRow);
    if (!stocks.length) throw new Error('No stock passed the first filter. Loosen the scan settings on the Data tab.');
    if (!stocks.some((s) => s.high52)) warnings.push('NSE’s list did not include 52-week highs, so only the day’s change is shown.');

    const date = quotes.reduce((max, q) => (q.date > max ? q.date : max), tradingDate);
    const result = { date, tradingDate, generatedAt: new Date().toISOString(), universeSize: quotes.length, settings, warnings, stocks };
    await this.store.putQuick(result);
    if (!fromLeaders) await this.store.putMarket(date, quotes);
    return result;
  }

  /** A year of prices for the most traded stocks, so the Bullish and Bearish tabs have something to read. */
  async runPatterns(count) {
    const settings = cleanSettings(await this.store.getSettings());
    const { tradingDate, quotes, fromLeaders, warnings } = await this.#readMarket();
    const symbols = [...new Set([
      ...mostTraded(quotes, settings, count),
      ...settings.extraSymbols,
      ...(await this.store.getWatchlist()),
    ])];
    if (!symbols.length) throw new Error('No stock to look through. Lower the minimum price on the Data tab.');
    this.#phase('Updating saved price history');
    await this.topUp(symbols, tradingDate).catch((err) => {
      console.warn(`Quick update unavailable (${err.message}). Downloading stock by stock instead.`);
    });

    const errors = [];
    let done = 0;
    let left = 0;
    this.#phase('Reading price history', 0, symbols.length);
    await mapLimit(symbols, this.config.concurrency, async (symbol) => {
      if (Date.now() > this.deadline) {
        left++;
        return;
      }
      try {
        await this.loadSymbol(symbol, tradingDate);
      } catch (err) {
        errors.push({ symbol, message: err.message });
      } finally {
        this.#phase('Reading price history', ++done, symbols.length);
      }
    });
    if (errors.length === symbols.length) throw new Error(`No price history could be downloaded. ${errors[0].symbol}: ${errors[0].message}`);
    if (left) warnings.push(outOfTime(left));

    const date = quotes.reduce((max, q) => (q.date > max ? q.date : max), tradingDate);
    const result = { date, tradingDate, generatedAt: new Date().toISOString(), count, stocks: symbols.length, failed: errors.length, universeSize: quotes.length, warnings };
    await this.store.putPatternScan(result);
    if (!fromLeaders) await this.store.putMarket(date, quotes);
    return result;
  }

  async run() {
    const settings = cleanSettings(await this.store.getSettings());
    const { tradingDate, quotes, fromLeaders, warnings } = await this.#readMarket();
    const candidates = prefilter(quotes, settings, { fromLeaders });
    const symbols = [...new Set([
      ...candidates.map((q) => q.symbol),
      ...settings.extraSymbols,
      ...(await this.store.getWatchlist()),
      ...(await recentSignalSymbols(this.store)),
    ])];
    this.#phase('Updating saved price history');
    await this.topUp(symbols, tradingDate).catch((err) => {
      console.warn(`Quick update unavailable (${err.message}). Downloading stock by stock instead.`);
    });

    const errors = [];
    // Filled in as stocks are analysed. Candidates come first in likeliest-first order.
    const partial = {
      partial: true,
      date: tradingDate,
      tradingDate,
      generatedAt: new Date().toISOString(),
      intraday: false,
      universeSize: quotes.length,
      settings,
      warnings,
      errors,
      failed: 0,
      stocks: [],
    };
    this.partial = partial;

    let done = 0;
    this.#phase('Reading price history', 0, symbols.length);
    let left = 0;
    const results = await mapLimit(symbols, this.config.concurrency, async (symbol) => {
      if (Date.now() > this.deadline) {
        left++;
        return null;
      }
      try {
        const stock = await this.analyzeSymbol(symbol, tradingDate, this.quotes.get(symbol));
        partial.stocks.push(stock);
        if (stock.date > partial.date) partial.date = stock.date;
        partial.intraday ||= stock.live;
        return stock;
      } catch (err) {
        errors.push({ symbol, message: err.message });
        partial.failed = errors.length;
        return null;
      } finally {
        this.#phase('Reading price history', ++done, symbols.length);
      }
    });

    const stocks = results.filter(Boolean);
    if (!stocks.length) {
      throw new Error(errors.length ? `No stock could be analysed. ${errors[0].symbol}: ${errors[0].message}` : 'No stock passed the first filter. Loosen the scan settings on the Data tab.');
    }
    if (left) warnings.push(outOfTime(left));
    const { date, intraday } = partial;
    const snapshot = {
      date,
      tradingDate,
      generatedAt: new Date().toISOString(),
      intraday,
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
  async loadSymbol(symbol, tradingDate, { wantActions = false } = {}) {
    const record = (await this.store.getSymbol(symbol)) ?? { symbol, bars: [], actions: [], actionsAt: null, checked: null };
    let newGap = false;
    let changed = false;

    if (record.checked !== tradingDate) {
      const last = record.bars.at(-1);
      if (!last || last.date < tradingDate) {
        // A first download is complete once it is within two weeks of the target date.
        const range = last
          ? { since: last.date }
          : { since: monthsBefore(tradingDate, this.config.historyMonths), slackDays: 14 };
        const fresh = await this.nse.history(symbol, range);
        const merged = new Map([...record.bars, ...fresh].map((b) => [b.date, b]));
        record.bars = [...merged.values()].sort((a, b) => a.date.localeCompare(b.date));
        newGap = Boolean(last) && hasPriceGap(record.bars.filter((b) => b.date >= last.date));
      }
      record.checked = tradingDate;
      changed = true;
    }

    // Splits and bonuses only matter where the price jumps, so most stocks never need this request.
    const due = !record.actionsAt || daysBetween(record.actionsAt, todayIst()) >= 7;
    if (newGap || (due && (wantActions || hasPriceGap(record.bars)))) {
      try {
        record.actions = await this.nse.corporateActions(symbol);
        record.actionsAt = todayIst();
      } catch (err) {
        record.actionsAt = null;
        console.warn(`Corporate actions for ${symbol}: ${err.message}`);
      }
      changed = true;
    }
    if (changed) await this.store.putSymbol(symbol, record);
    return record;
  }

  /**
   * After the first scan most saved histories are only one day behind, and NSE can give
   * that day for 50 stocks in one request. Anything that doesn't line up is left alone,
   * to be downloaded stock by stock as usual.
   */
  async topUp(symbols, tradingDate) {
    const saved = await mapLimit(symbols, STORE_READS, (symbol) => this.store.getSymbol(symbol));
    const behind = saved.filter((r) => r?.bars.length && r.checked !== tradingDate && r.bars.at(-1).date < tradingDate);
    if (behind.length < 10) return;

    // One ordinary download shows which day came before this one, and checks the quotes against it.
    const probe = await this.loadSymbol(behind[0].symbol, tradingDate);
    const [previous, latest] = probe.bars.slice(-2);
    if (latest?.date !== tradingDate) return;
    const ready = behind.slice(1).filter((r) => r.bars.at(-1).date === previous.date);
    const quotes = await this.nse.bulkQuotes([probe.symbol, ...ready.map((r) => r.symbol)]);

    const check = quotes.get(probe.symbol);
    const agrees = check?.date === tradingDate
      && Math.abs(check.close / latest.close - 1) <= 0.001
      && Math.abs(check.volume / latest.volume - 1) <= 0.01;
    if (!agrees) return;

    for (const record of ready) {
      const last = record.bars.at(-1);
      const q = quotes.get(record.symbol);
      const usable = q?.date === tradingDate
        && Math.abs(q.prevClose / last.close - 1) <= 0.001 // proves no day is missing in between
        && q.open > 0 && q.low > 0 && q.high >= q.low && q.close > 0 && q.volume > 0
        && !hasPriceGap([last, q]); // a split or bonus day goes the long way round
      if (!usable) continue;
      record.bars.push({ ...q, value: null });
      record.checked = tradingDate;
      await this.store.putSymbol(record.symbol, record);
    }
  }

  /**
   * The prices from before a stock's stored year, back to about five years. Each call asks NSE
   * for a few more pages, so the screen can show progress and no single request runs long.
   */
  async loadOlder(symbol, record, { pages = 4 } = {}) {
    const saved = (await this.store.getOlder(symbol)) ?? { symbol, bars: [], complete: false };
    if (saved.complete || !record.bars.length) return saved;
    // A stored year that starts well short of a year ago means the stock listed then: there is nothing older.
    const yearAgo = monthsBefore(record.bars.at(-1).date, this.config.historyMonths);
    if (daysBetween(yearAgo, record.bars[0].date) > 45) return { ...saved, complete: true };
    const since = monthsBefore(record.bars.at(-1).date, CHART_MONTHS);
    const found = await this.nse.historyBefore(symbol, saved.bars[0]?.date ?? record.bars[0].date, { since, slackDays: 14, maxPages: pages });
    saved.bars = [...found.bars, ...saved.bars];
    saved.complete = found.done;
    await this.store.putOlder(symbol, saved);
    return saved;
  }

  /** History plus today's live candle, adjusted for splits and bonuses. */
  series(record, quote, options) {
    const live = liveBar(quote, record.bars.at(-1));
    const result = adjustBars(live ? [...record.bars, live] : record.bars, record.actions, options);
    if (!record.actionsAt && hasPriceGap(record.bars)) result.warnings.push('Splits and bonuses could not be checked for this stock.');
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
