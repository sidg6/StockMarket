// A stand-in for NSE's two MCP servers, used by `--demo` and the tests.
// Every company and price here is made up. Reply shapes follow NSE's published tools.

import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { SHAPES, shapeBars } from './shapes.js';

const SECTORS = 'AUTO BANK CEMENT CHEM DEFENCE ENERGY FMCG FORGE GAS GEMS HOTELS INFRA IT JUTE LOGIST METALS MEDIA MOTORS PAPER PHARMA PORTS POWER RAIL REALTY RETAIL RUBBER SHIP SOLAR STEEL SUGAR TEA TELECOM TEXTILE TYRES WIRES WOOD AGRO AVIATE CABLES FIBRE OILS PAINTS'.split(' ');
const SHAPE_NAMES = 'GLASS INK LEATHER FOAM ZINC SALT SILK COIR PLY TILE BRICK GLUE CORK WAX DYE FELT LINEN NICKEL COPPER CLAY QUARTZ AMBER'.split(' ');
const PATTERNS = ['break52', 'break20', 'near', 'down', 'sideways', 'break52', 'near', 'break50'];
const SESSIONS = 330;
const EARLIER = 970; // sessions before those, so week and month charts have about five years

function random(seed) {
  let a = seed * 2654435761;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tradingDays(count) {
  const days = [];
  const d = new Date(Date.now() + 5.5 * 3600000 - 86400000);
  while (days.length < count) {
    const iso = d.toISOString().slice(0, 10);
    const holiday = ['01-26', '08-15', '10-02', '12-25'].includes(iso.slice(5)); // closed every year
    if (d.getUTCDay() % 6 !== 0 && !holiday) days.unshift(iso);
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return days;
}

const round = (v) => Math.round(v * 20) / 20;

function makeStock(index, dates) {
  const rand = random(index + 11);
  const noise = (size) => (rand() - 0.5) * 2 * size;
  const pattern = PATTERNS[index % PATTERNS.length];
  const n = dates.length;
  const pivot = 90 + rand() ** 2 * 2400;
  const close = new Array(n);

  // Walk backwards from the base price. A positive drift means the stock rose into its base.
  const drift = { break52: 0.0022, near: 0.0018, break50: 0.0008, break20: -0.0016, down: -0.0022, sideways: 0 }[pattern];
  const baseStart = n - 31;
  close[baseStart] = pivot;
  for (let i = baseStart - 1; i >= 0; i--) {
    close[i] = close[i + 1] / (1 + drift + noise(0.014));
    if (pattern.startsWith('break5') || pattern === 'near') close[i] = Math.min(close[i], pivot * (0.99 - noise(0.01)));
  }
  for (let i = baseStart + 1; i < n; i++) close[i] = pivot * (1 + noise(pattern === 'down' ? 0.035 : 0.022));
  if (pattern === 'down') for (let i = baseStart + 1; i < n; i++) close[i] *= 1 - (i - baseStart) * 0.004;

  // Stocks with a split or bonus get enough volume to stay above the scan's turnover floor.
  const volumeBase = index === 0 || index === 5 ? 900000 : 40000 + rand() ** 2 * 2500000;
  const bars = close.map((c, i) => {
    const open = i ? close[i - 1] * (1 + noise(0.006)) : c;
    return {
      date: dates[i],
      open: round(open),
      high: round(Math.max(open, c) * (1 + rand() * 0.009)),
      low: round(Math.min(open, c) * (1 - rand() * 0.009)),
      close: round(c),
      volume: Math.round(volumeBase * (0.7 + rand() * 0.6)),
    };
  });

  const window = { break52: 250, near: 250, break50: 50, break20: 20 }[pattern];
  if (window) {
    const ceiling = Math.max(...bars.slice(-1 - window, -1).map((b) => b.high));
    const last = bars[n - 1];
    const target = pattern === 'near' ? ceiling * (0.983 + rand() * 0.012) : ceiling * (1.008 + rand() * 0.035);
    last.open = round(bars[n - 2].close * 1.004);
    last.close = round(target);
    last.high = round(Math.max(target * (1 + rand() * 0.004), last.open));
    last.low = round(Math.min(last.open, target) * 0.994);
    last.volume = Math.round(volumeBase * (pattern === 'near' ? 1.2 + rand() * 0.5 : 1.7 + rand() * 2.6));
  }

  // An earlier high-volume breakout on some stocks, so the History tab has results to show.
  if (index % 3 === 0) {
    const at = n - 1 - [12, 8, 5, 3][index % 4];
    const top = Math.max(...bars.slice(at - 20, at).map((b) => b.high));
    const b = bars[at];
    b.close = round(top * 1.012);
    b.high = round(b.close * 1.003);
    b.volume = Math.round(volumeBase * (2 + rand()));
    const last = bars[n - 1];
    if (pattern.startsWith('break') && b.high >= last.close) {
      last.close = round(b.high * 1.012);
      last.high = round(last.close * 1.003);
    }
  }

  bars.forEach((b, i) => {
    b.prevClose = i ? bars[i - 1].close : b.open;
    b.totalTradedValue = Math.round(b.volume * b.close);
    b.deliveryQty = 0;
  });
  const high52 = Math.max(...bars.slice(-250).map((b) => b.high));
  return { symbol: `DEMO${SECTORS[index]}`, bars, high52, actions: [] };
}

/** Make one stock's raw history look pre-split / pre-bonus, the way bhavcopy data does. */
function addAction(stock, sessionsAgo, multiplier, action) {
  const at = stock.bars.length - sessionsAgo;
  for (let i = 0; i < at; i++) {
    const b = stock.bars[i];
    for (const key of ['open', 'high', 'low', 'close', 'prevClose']) b[key] = round(b[key] / multiplier);
    b.volume = Math.round(b.volume * multiplier);
  }
  stock.actions.push({ exDate: stock.bars[at].date, ...action });
}

/** One made-up stock for each chart and candle pattern, so the Bullish and Bearish tabs have examples. */
function makeShapedStocks(dates) {
  return Object.entries(SHAPES).map(([id, shape], i) => {
    const bars = shapeBars(shape, dates, { seed: i + 1, volume: 900000 + (i % 7) * 250000 });
    bars.forEach((b, k) => {
      b.prevClose = k ? bars[k - 1].close : b.open;
      b.totalTradedValue = Math.round(b.volume * b.close);
      b.deliveryQty = 0;
    });
    return { symbol: `DEMO${SHAPE_NAMES[i]}`, bars, high52: Math.max(...bars.slice(-250).map((b) => b.high)), actions: [], shape: id };
  });
}

/**
 * Earlier made-up prices in front of a stock's recent ones. They swing back and forth
 * around a slowly moving middle, so that there are turns for support and resistance to find.
 */
function prependHistory(stock, dates, seed) {
  const rand = random(seed);
  const [first] = stock.bars;
  const phase = rand() * Math.PI * 2;
  const middle = (k) => first.open * (1 + 0.16 * (Math.sin(k / 55 + phase) - Math.sin(phase)) + 0.07 * Math.sin(k / 14));
  const volume = stock.bars.slice(0, 30).reduce((sum, b) => sum + b.volume, 0) / 30;
  // Built from the newest backwards, so that they join on to the first recent candle.
  const earlier = [];
  let close = first.open;
  for (let k = 1; k <= dates.length; k++) {
    const open = close + (middle(k) - close) * 0.1 + close * (rand() - 0.5) * 0.026;
    earlier.push({
      date: dates[dates.length - k],
      open: round(open),
      high: round(Math.max(open, close) * (1 + rand() * 0.009)),
      low: round(Math.min(open, close) * (1 - rand() * 0.009)),
      close: round(close),
      volume: Math.round(volume * (0.7 + rand() * 0.6)),
    });
    close = open;
  }
  earlier.reverse().forEach((b, i) => {
    b.prevClose = i ? earlier[i - 1].close : b.open;
    b.totalTradedValue = Math.round(b.volume * b.close);
    b.deliveryQty = 0;
  });
  stock.bars = [...earlier, ...stock.bars];
}

export function makeMarket({ shapes = false } = {}) {
  const all = tradingDays(SESSIONS + EARLIER);
  const dates = all.slice(-SESSIONS);
  const stocks = SECTORS.map((_, i) => makeStock(i, dates));
  if (shapes) stocks.push(...makeShapedStocks(dates));
  stocks.forEach((stock, i) => prependHistory(stock, all.slice(0, EARLIER), i + 401));
  // After the earlier prices are in, so that they look raw too.
  addAction(stocks[0], 70, 0.2, { actionType: 'SPLIT', purpose: 'Face Value Split (Sub-Division) - From Rs 10/- Per Share To Rs 2/- Per Share', adjustmentFactor: 5 });
  addAction(stocks[5], 120, 0.5, { actionType: 'BONUS', purpose: 'Bonus 1:1', adjustmentFactor: 0.5 });
  return { dates, stocks };
}

const text = { type: 'string' };
const int = { type: 'integer' };
const tool = (name, properties) => ({ name, inputSchema: { type: 'object', properties, required: Object.keys(properties) } });

const TOOLS = {
  eod: [
    tool('get_stock_history', { symbol: text, months: int, endDate: text }),
    tool('get_corporate_actions', { symbol: text, fromDate: text, toDate: text }),
    tool('get_market_breadth', { date: text }),
    tool('get_top_by_volume', { date: text, n: int, sortBy: { type: 'string', enum: ['volume', 'value'] } }),
    tool('get_top_movers', { date: text, n: int, direction: { type: 'string', enum: ['gain', 'loss'] } }),
    tool('search_symbols', { query: text }),
    tool('get_bulk_quote', { symbols: { type: 'array', items: text } }),
  ],
  live: [
    tool('cm_get_equity_stocks', { limit: int, symbolFilter: text }),
    tool('nse_get_market_movers', { indexName: text, limit: int }),
  ],
};

/**
 * @param liveAhead  when true, the live server is one session ahead of end-of-day data (market hours)
 */
export function createHandlers({ liveAhead = false, shapes = false, market = makeMarket({ shapes }) } = {}) {
  const { stocks, dates } = market;
  const eodBars = (s) => (liveAhead ? s.bars.slice(0, -1) : s.bars);
  const eodDate = dates.at(liveAhead ? -2 : -1);
  const liveDate = dates.at(-1);
  const find = (symbol) => stocks.find((s) => s.symbol === symbol);
  const changeOf = (bar) => Math.round((bar.close / bar.prevClose - 1) * 10000) / 100;

  const quote = (s) => {
    const bar = s.bars.at(-1);
    return {
      symbol: s.symbol, series: 'EQ', open: bar.open, high: bar.high, low: bar.low,
      preClose: bar.prevClose, lastTradedPrice: bar.close, change: round(bar.close - bar.prevClose),
      perChange: changeOf(bar), volume: bar.volume, value: Math.round(bar.totalTradedValue / 1e5) / 100,
      fiftyTwoWeekHigh: s.high52,
      fiftyTwoWeekLow: Math.min(...s.bars.slice(-250).map((b) => b.low)),
      latestTimestamp: `${liveDate} 16:00:00`,
    };
  };
  const eodRow = (s) => {
    const bar = eodBars(s).at(-1);
    return { symbol: s.symbol, open: bar.open, high: bar.high, low: bar.low, close: bar.close, prev_close: bar.prevClose, pct_change: changeOf(bar), volume: bar.volume, turnover: bar.totalTradedValue, date: eodDate };
  };

  const calls = {
    get_stock_history({ symbol, months, endDate }) {
      const stock = find(symbol);
      if (!stock) return { error: `Symbol not found: ${symbol}` };
      const all = eodBars(stock);
      const end = endDate === 'today' || !endDate ? eodDate : endDate;
      const upTo = all.filter((b) => b.date <= end);
      const data = upTo.slice(-(months || 3) * 21);
      const earlier = upTo[upTo.length - data.length - 1];
      return { symbol, from_date: data[0]?.date, to_date: data.at(-1)?.date, trading_days: data.length, data, next_end_date: earlier?.date ?? null };
    },
    get_corporate_actions({ symbol }) {
      const actions = find(symbol)?.actions ?? [];
      return { symbol, count: actions.length, actions };
    },
    get_market_breadth() {
      const rows = stocks.map(eodRow);
      const advances = rows.filter((r) => r.pct_change > 0).length;
      const declines = rows.filter((r) => r.pct_change < 0).length;
      return { date: eodDate, total_stocks: rows.length, advances, declines, unchanged: rows.length - advances - declines, ad_ratio: Math.round((advances / Math.max(1, declines)) * 100) / 100 };
    },
    get_top_by_volume({ n, sortBy }) {
      const rows = stocks.map(eodRow).sort((a, b) => (sortBy === 'value' ? b.turnover - a.turnover : b.volume - a.volume));
      return { date: eodDate, stocks: rows.slice(0, n || 10) };
    },
    get_top_movers({ n, direction }) {
      const sign = direction === 'loss' ? -1 : 1;
      const rows = stocks.map(eodRow).sort((a, b) => sign * (b.pct_change - a.pct_change));
      return { date: eodDate, stocks: rows.slice(0, n || 10) };
    },
    search_symbols({ query }) {
      const q = query.toUpperCase();
      const results = stocks.filter((s) => s.symbol.includes(q)).map((s) => ({ symbol: s.symbol, last_close: eodBars(s).at(-1).close, last_date: eodDate }));
      return { count: results.length, results };
    },
    get_bulk_quote({ symbols }) {
      return { quotes: symbols.slice(0, 50).map(find).filter(Boolean).map((s) => {
        const { turnover, ...row } = eodRow(s);
        return row;
      }) };
    },
    cm_get_equity_stocks({ limit, symbolFilter }) {
      const rows = stocks.filter((s) => s.symbol.startsWith(symbolFilter)).slice(0, limit || 100).map(quote);
      return { segment: 'EQUITY', updatedAt: `${liveDate}T10:30:00Z`, returned: rows.length, stocks: rows };
    },
    nse_get_market_movers({ limit }) {
      const rows = stocks.map((s) => {
        const q = quote(s);
        return { symbol: q.symbol, series: 'EQ', ltp: q.lastTradedPrice, prev_price: q.preClose, perChange: q.perChange, trade_quantity: q.volume, turnover: q.value * 100 };
      }).sort((a, b) => b.perChange - a.perChange);
      return { segment: 'allSec', gainersUpdatedAt: `${liveDate}T10:30:00Z`, gainers: rows.slice(0, limit || 10), losers: rows.slice(-(limit || 10)).reverse() };
    },
  };
  return { calls, market };
}

export async function startMockNse(options = {}) {
  const { calls, market } = createHandlers(options);
  const sessions = new Set();
  const log = [];

  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const group = req.url.startsWith('/cmmkt') ? 'live' : 'eod';
    const reply = (status, value, headers = {}) => {
      res.writeHead(status, headers);
      res.end(value);
    };
    if (req.method !== 'POST') return reply(501, 'Unsupported Request');
    if (!req.headers.accept?.includes('text/event-stream')) return reply(400, 'Not Acceptable');

    const message = JSON.parse(body);
    const sse = (result, headers = {}) =>
      reply(200, `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: message.id, result })}\n\n`, { 'Content-Type': 'text/event-stream', ...headers });

    if (message.method === 'initialize') {
      const id = randomUUID();
      sessions.add(id);
      return sse({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: `mock-${group}` } }, { 'Mcp-Session-Id': id });
    }
    if (!sessions.has(req.headers['mcp-session-id'])) return reply(404, 'Session not found');
    if (message.method === 'notifications/initialized') return reply(202, '');
    if (message.method === 'tools/list') return sse({ tools: TOOLS[group] });

    const { name, arguments: args } = message.params;
    log.push({ name, args });
    const known = TOOLS[group].find((t) => t.name === name);
    const missing = known?.inputSchema.required.filter((k) => !(k in args));
    if (!known || missing.length) return sse({ isError: true, content: [{ type: 'text', text: `Bad call ${name}: ${missing}` }] });
    return sse({ content: [{ type: 'text', text: JSON.stringify(calls[name](args)) }, { type: 'text', text: 'Sample data. Not investment advice.' }] });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  server.unref();
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    eodUrl: `${base}/bhavcopy/cm/mcp`,
    liveUrl: `${base}/cmmkt/mcp`,
    mock: { server, sessions, log, market },
  };
}
