// The only file that knows NSE's tool names and reply shapes.
// Argument names are matched against each tool's published input schema at run time,
// and replies are read by looking for known field names, so small changes don't break it.

import { dayBefore, daysBetween, istDate, monthsBefore, todayIst, toIsoDate } from './dates.js';
import { withRetry } from './limiter.js';
import { McpError } from './mcpClient.js';
import { SYMBOL_RE } from '../shared/breakout.js';

const ALIASES = {
  endDate: ['end_date', 'toDate', 'to_date'],
  fromDate: ['from_date', 'from', 'startDate'],
  toDate: ['to_date', 'to', 'endDate'],
  date: ['trade_date', 'as_of_date'],
  count: ['n', 'limit', 'top_n'],
  symbolFilter: ['symbol_filter', 'prefix', 'filter'],
  symbols: ['symbol_list', 'symbolList'],
  sortBy: ['sort_by', 'by', 'metric'],
  direction: ['type', 'mover_type'],
  query: ['q', 'keyword', 'search'],
  indexName: ['index_name', 'index'],
};
const SYNONYMS = { value: ['value', 'turnover'], gain: ['gain', 'gainers', 'up'] };
const flat = (s) => s.toLowerCase().replace(/[_-]/g, '');

export function buildArgs(tool, wanted) {
  const props = tool.inputSchema?.properties ?? {};
  const args = {};
  for (const [name, value] of Object.entries(wanted)) {
    const names = [name, ...(ALIASES[name] ?? [])].map(flat);
    const key = names.map((n) => Object.keys(props).find((k) => flat(k) === n)).find(Boolean);
    if (!key) continue;
    const allowed = props[key].enum;
    args[key] = !allowed || allowed.includes(value)
      ? value
      : (allowed.find((a) => (SYNONYMS[value] ?? [value]).includes(String(a).toLowerCase())) ?? value);
  }
  // NSE marks most parameters as required: send 0 or "" to mean "use the default".
  for (const key of tool.inputSchema?.required ?? []) {
    if (key in args) continue;
    const { type, default: fallback } = props[key] ?? {};
    if (fallback !== undefined) args[key] = fallback;
    else if (type === 'integer' || type === 'number') args[key] = 0;
    else if (type === 'array') args[key] = [];
    else if (type === 'boolean') args[key] = false;
    else args[key] = flat(key) === 'date' ? 'today' : '';
  }
  return args;
}

export function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !v.trim()) return null;
  const n = Number(v.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

const pick = (row, keys) => {
  for (const key of keys) {
    const v = row?.[key];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
};
const pickNum = (row, keys) => num(pick(row, keys));
const positive = (v) => (v > 0 ? v : null);

/** First array anywhere in the reply whose items pass `test`. */
export function findRows(payload, test) {
  const queue = [payload];
  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node) && node[0] && typeof node[0] === 'object' && test(node[0])) return node;
    queue.push(...Object.values(node));
  }
  return [];
}

/** Turnover arrives in rupees, lakh or crore depending on the tool. Pick the unit that fits price × volume. */
export function turnoverCr(raw, volume, price) {
  const estimate = volume && price ? (volume * price) / 1e7 : null;
  if (!(raw > 0)) return estimate;
  if (!estimate) return raw > 1e6 ? raw / 1e7 : raw;
  return [raw, raw / 100, raw / 1e7].reduce((best, c) =>
    Math.abs(Math.log(c / estimate)) < Math.abs(Math.log(best / estimate)) ? c : best,
  );
}

export function normalizeQuote(row, updatedAt) {
  const ltp = pickNum(row, ['lastTradedPrice', 'lastPrice', 'ltp', 'close', 'last_close']);
  const prevClose = pickNum(row, ['preClose', 'preClosePrice', 'previousClose', 'prevClose', 'prev_close', 'prev_price']);
  const volume = pickNum(row, ['volume', 'totalTradedVolume', 'trade_quantity']) ?? 0;
  let changePct = pickNum(row, ['perChange', 'pChange', 'pct_change', 'changePct']);
  if (changePct === null && ltp && prevClose) changePct = (ltp / prevClose - 1) * 100;
  return {
    symbol: String(row.symbol).toUpperCase(),
    series: row.series ?? 'EQ',
    open: pickNum(row, ['open', 'openPrice']),
    high: pickNum(row, ['high', 'highPrice', 'dayHigh']),
    low: pickNum(row, ['low', 'lowPrice', 'dayLow']),
    ltp,
    prevClose,
    changePct,
    volume,
    valueCr: turnoverCr(pickNum(row, ['value', 'totalTradedValue', 'turnover', 'traded_value']), volume, ltp),
    high52: positive(pickNum(row, ['fiftyTwoWeekHigh', 'yearHigh', 'ch52WeekHigh', '52w_high'])),
    date: istDate(pick(row, ['latestTimestamp', 'date']) ?? updatedAt),
  };
}

export function normalizeQuotes(payload, rows) {
  return (rows ?? findRows(payload, (r) => r.symbol !== undefined))
    .map((r) => normalizeQuote(r, payload?.updatedAt ?? payload?.date))
    .filter((q) => q.ltp > 0 && SYMBOL_RE.test(q.symbol));
}

const CLOSE_KEYS = ['close', 'closePrice', 'ltp'];
const DATE_KEYS = ['date', 'timestamp', 'tradeDate', 'trade_date'];

export function normalizeBars(payload) {
  return findRows(payload, (r) => pick(r, CLOSE_KEYS) !== undefined && pick(r, DATE_KEYS) !== undefined)
    .map((r) => {
      const close = pickNum(r, CLOSE_KEYS);
      const open = pickNum(r, ['open', 'openPrice']) || close;
      return {
        date: toIsoDate(pick(r, DATE_KEYS)),
        open,
        high: pickNum(r, ['high', 'highPrice']) || Math.max(open, close),
        low: pickNum(r, ['low', 'lowPrice']) || Math.min(open, close),
        close,
        prevClose: pickNum(r, ['prevClose', 'prev_close', 'previousClose']),
        volume: pickNum(r, ['volume', 'totalTradedVolume']) ?? 0,
        value: pickNum(r, ['totalTradedValue', 'traded_value', 'turnover']),
      };
    })
    .filter((b) => b.date && b.close > 0);
}

export function normalizeActions(payload) {
  return findRows(payload, (r) => pick(r, ['exDate', 'ex_date']) !== undefined)
    .map((r) => ({
      exDate: toIsoDate(pick(r, ['exDate', 'ex_date'])),
      type: String(pick(r, ['actionType', 'action_type', 'type']) ?? ''),
      purpose: String(pick(r, ['purpose', 'subject', 'description']) ?? ''),
      factor: pickNum(r, ['adjustmentFactor', 'adjustment_factor', 'factor']),
    }))
    .filter((a) => a.exDate);
}

export const normalizeBreadth = (p) => ({
  date: toIsoDate(pick(p, ['date', 'trade_date'])),
  advances: pickNum(p, ['advances']),
  declines: pickNum(p, ['declines']),
  unchanged: pickNum(p, ['unchanged']),
  total: pickNum(p, ['total_stocks', 'total']),
  adRatio: pickNum(p, ['ad_ratio', 'adRatio']),
});

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export class NseData {
  stats = { requests: 0, ms: 0 }; // for the timing line printed after a scan

  constructor({ eod, live, limit }) {
    this.clients = { eod, live };
    this.limit = limit;
  }

  call(server, name, wanted) {
    const client = this.clients[server];
    return withRetry(() =>
      this.limit(async () => {
        const tool = (await client.listTools()).find((t) => t.name === name);
        if (!tool) throw new McpError(`NSE no longer lists the tool "${name}"`);
        const started = Date.now();
        try {
          return await client.callTool(name, buildArgs(tool, wanted));
        } finally {
          this.stats.requests++;
          this.stats.ms += Date.now() - started;
        }
      }),
    );
  }

  async breadth(date = 'today') {
    const result = normalizeBreadth(await this.call('eod', 'get_market_breadth', { date }));
    if (!result.date) throw new McpError('Market breadth reply had no date');
    return result;
  }

  /** The live list is capped at 500 rows per call, so it is read one first letter at a time. */
  async allEquities(onProgress = () => {}) {
    const found = new Map();
    const queue = [...ALPHABET];
    let total = queue.length;
    let done = 0;
    let failures = 0;
    let truncated = false;
    let isPrefixFilter = true;

    const read = async (prefix) => {
      try {
        const payload = await this.call('live', 'cm_get_equity_stocks', { count: 500, symbolFilter: prefix });
        const rows = normalizeQuotes(payload);
        if (rows.some((r) => !r.symbol.startsWith(prefix))) isPrefixFilter = false;
        for (const row of rows) found.set(row.symbol, row);
        if (rows.length >= 500) {
          if (isPrefixFilter && prefix.length < 3) {
            const more = [...`${ALPHABET}&-`].map((c) => prefix + c);
            total += more.length;
            queue.push(...more);
          } else truncated = true;
        }
      } catch (err) {
        // Some letters have no listed stock, which NSE may report as an error.
        if (!/not found|no (data|stocks|records|results)/i.test(err.message) && ++failures > 5) throw err;
      }
      onProgress(++done, total);
    };

    while (queue.length) await Promise.all(queue.splice(0).map(read));
    return { rows: [...found.values()], complete: !truncated && failures === 0 };
  }

  /** Fallback universe when the live server is down: the day's leaders from end-of-day data. */
  async leaders(date) {
    const replies = await Promise.all([
      this.call('eod', 'get_top_by_volume', { date, count: 50, sortBy: 'value' }),
      this.call('eod', 'get_top_movers', { date, count: 50, direction: 'gain' }),
    ]);
    const rows = replies.flatMap((p) => normalizeQuotes(p));
    return [...new Map(rows.map((r) => [r.symbol, r])).values()];
  }

  /**
   * Daily bars back to `since`, following NSE's three-month pages.
   * `slackDays` accepts a result that stops just short, instead of spending a whole page on a few days.
   */
  async history(symbol, { since, slackDays = 0, maxPages = 8 } = {}) {
    const goal = since && new Date(Date.parse(since) + slackDays * 86400000).toISOString().slice(0, 10);
    const bars = new Map();
    let endDate = 'today';
    let justListed = false; // the first three months start late, so the stock is new
    for (let page = 0; page < maxPages; page++) {
      let payload;
      try {
        payload = await this.call('eod', 'get_stock_history', { symbol, months: 3, endDate });
      } catch (err) {
        // Before listing or NSE's 5-year limit. For a new stock, whatever NSE answers about
        // the months before it listed, there is nothing there to lose. A dropped connection
        // is not an answer, so it still fails and is tried again later.
        if (page > 0 && ((justListed && !err.transient) || /not found|no data/i.test(err.message))) break;
        throw err;
      }
      const rows = normalizeBars(payload);
      const before = bars.size;
      for (const bar of rows) bars.set(bar.date, bar);
      if (bars.size === before) break;
      const oldest = rows.reduce((min, b) => (b.date < min ? b.date : min), rows[0].date);
      if (page === 0) justListed = daysBetween(monthsBefore(todayIst(), 3), oldest) > 21;
      if (goal && oldest <= goal) break;
      endDate = payload.next_end_date ?? dayBefore(oldest);
    }
    return [...bars.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  /**
   * Daily bars from before `date`, a few three-month pages at a time, for the longer charts.
   * `done` says there is nothing more to ask for: `since` is reached, or NSE has nothing older.
   */
  async historyBefore(symbol, date, { since, slackDays = 0, maxPages = 4 }) {
    const goal = new Date(Date.parse(since) + slackDays * 86400000).toISOString().slice(0, 10);
    const bars = new Map();
    let endDate = dayBefore(date);
    let done = date <= goal;
    for (let page = 0; page < maxPages && !done; page++) {
      let payload;
      try {
        payload = await this.call('eod', 'get_stock_history', { symbol, months: 3, endDate });
      } catch (err) {
        if (!/not found|no data/i.test(err.message)) throw err; // before listing or 5-year limit
        done = true;
        break;
      }
      const rows = normalizeBars(payload).filter((b) => b.date < date && !bars.has(b.date));
      if (!rows.length) {
        done = true;
        break;
      }
      for (const bar of rows) bars.set(bar.date, bar);
      const oldest = rows.reduce((min, b) => (b.date < min ? b.date : min), rows[0].date);
      done = oldest <= goal;
      endDate = payload.next_end_date ?? dayBefore(oldest);
    }
    return { bars: [...bars.values()].sort((a, b) => a.date.localeCompare(b.date)), done };
  }

  /** The latest end-of-day candle for many stocks, 50 to a request. */
  async bulkQuotes(symbols) {
    const groups = [];
    for (let i = 0; i < symbols.length; i += 50) groups.push(symbols.slice(i, i + 50));
    const found = new Map();
    await Promise.all(groups.map(async (group) => {
      const payload = await this.call('eod', 'get_bulk_quote', { symbols: group });
      for (const row of findRows(payload, (r) => r.symbol !== undefined)) {
        found.set(String(row.symbol).toUpperCase(), {
          date: toIsoDate(pick(row, DATE_KEYS)),
          open: pickNum(row, ['open', 'openPrice']),
          high: pickNum(row, ['high', 'highPrice']),
          low: pickNum(row, ['low', 'lowPrice']),
          close: pickNum(row, CLOSE_KEYS),
          prevClose: pickNum(row, ['prev_close', 'prevClose', 'previousClose']),
          volume: pickNum(row, ['volume', 'totalTradedVolume']),
        });
      }
    }));
    return found;
  }

  async corporateActions(symbol) {
    return normalizeActions(await this.call('eod', 'get_corporate_actions', { symbol, fromDate: '', toDate: '' }));
  }

  async movers(count = 10) {
    const p = await this.call('live', 'nse_get_market_movers', { indexName: '', count });
    return {
      updatedAt: p.gainersUpdatedAt ?? p.updatedAt ?? null,
      gainers: normalizeQuotes(p, p.gainers ?? []),
      losers: normalizeQuotes(p, p.losers ?? []),
    };
  }

  async topByValue(count = 10, date = 'today') {
    return normalizeQuotes(await this.call('eod', 'get_top_by_volume', { date, count, sortBy: 'value' }));
  }

  async search(query) {
    const p = await this.call('eod', 'search_symbols', { query });
    return findRows(p, (r) => r.symbol !== undefined)
      .map((r) => ({ symbol: String(r.symbol).toUpperCase(), close: pickNum(r, ['last_close', 'close']), lastDate: toIsoDate(r.last_date) }))
      .filter((r) => SYMBOL_RE.test(r.symbol))
      .slice(0, 15);
  }
}
