// Margin funding (MTF): how many of a company's shares were bought with money lent by brokers.
// NSE publishes it in a daily report. Its website terms don't allow programs to download from it,
// so the files are downloaded by hand, added on the Data tab and read here:
//   "CM - Margin Trading Disclosure"   shares funded and rupees lent, stock by stock
//   "CM - Bhavcopy (PR.zip)"           its mcap file has each company's number of shares

import { SYMBOL_RE } from '../shared/breakout.js';
import { toIsoDate } from './dates.js';
import { isZip, unzip } from './zip.js';

/** A problem with the added file, worded for the person who added it. */
export class UploadError extends Error {}

const EQUITY_SERIES = ['EQ', 'BE', 'BZ', 'SM', 'ST', 'SZ']; // other series under a symbol are bonds and the like

/** Rows of cells. A cell in quotes may hold commas. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

const tidy = (cell) => cell.replace(/\s+/g, ' ').trim().toLowerCase();
const number = (cell) => {
  const text = String(cell ?? '').replace(/[,\s]/g, '');
  return text && Number.isFinite(Number(text)) ? Number(text) : null;
};
const symbolIn = (cell) => {
  const symbol = String(cell ?? '').trim().toUpperCase();
  return SYMBOL_RE.test(symbol) ? symbol : null;
};

/** The day a file is for, from the digits in its name: PR301226.zip, mrg_trading_30122026.csv. */
export function dateInName(name) {
  const m = name.match(/(?<!\d)(\d{2})(\d{2})(\d{4}|\d{2})(?!\d)/);
  if (!m) return null;
  const iso = `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2]}-${m[1]}`;
  const time = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(iso) && iso > '2015' ? iso : null;
}

// The columns that name the stock. A corrected report repeats its columns further right.
function stockColumns(head) {
  const at = (test) => head.flatMap((cell, i) => (test(cell) ? [i] : []));
  const symbols = at((c) => c.includes('symbol'));
  return symbols.length ? symbols : at((c) => /name of (the )?(stock|scrip|security)|^scrip\b/.test(c));
}

const MONTH_DATE = /(?<!\d)\d{1,2}[- ](jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[- ]\d{4}/i;
const dateInRows = (rows) => toIsoDate(rows.map((r) => r.join(' ').match(MONTH_DATE)?.[0]).find(Boolean));

/** NSE's margin trading report, or null if these rows are something else. */
export function readMarginRows(rows, fileName = '') {
  for (let at = 0; at < rows.length; at++) {
    const head = rows[at].map(tidy);
    const starts = stockColumns(head);
    const sets = starts.flatMap((i, n) => {
      const own = head.slice(i + 1, starts[n + 1]);
      const amount = own.findIndex((c) => /amt|amount|lakh|lacs/.test(c));
      const qty = own.findIndex((c, j) => j !== amount && /qty|quantity|(no\.?|number) ?of shares/.test(c) && !/amt|amount/.test(c));
      return qty >= 0 && amount >= 0 ? [{ symbol: i, qty: i + 1 + qty, amount: i + 1 + amount }] : [];
    });
    const set = sets.at(-1); // the rightmost is the corrected one
    if (!set) continue;
    // Other NSE files also list symbols with quantities. This one has to be about financing.
    const above = rows.slice(0, at);
    const aboutMargin = /mrg|margin/i.test(fileName)
      || /financ|\bfin\b|fund/.test(`${head[set.qty]} ${head[set.amount]}`)
      || above.some((r) => r.some((c) => /outstanding|margin/i.test(c)));
    if (!aboutMargin) return null;
    const stocks = {};
    for (const row of rows.slice(at + 1)) {
      const symbol = symbolIn(row[set.symbol]);
      const qty = number(row[set.qty]);
      if (symbol && qty !== null) stocks[symbol] = [qty, number(row[set.amount])];
    }
    // The report's own total of money lent at the end of the day (in lakh), to check the rows against.
    const totals = above.find((r) => r.some((c) => /outstanding/i.test(c) && /\bend\b|closing/i.test(c)));
    return { stocks, date: dateInRows(above), total: totals?.map(number).filter((v) => v !== null).at(-1) ?? null };
  }
  return null;
}

/** The mcap file inside PR.zip, or null if these rows are something else. */
export function readShareRows(rows) {
  const at = rows.findIndex((r) => r.map(tidy).includes('symbol') && r.map(tidy).includes('issue size'));
  if (at < 0) return null;
  const head = rows[at].map(tidy);
  const [symbolAt, seriesAt, sizeAt, dateAt] = ['symbol', 'series', 'issue size', 'trade date'].map((name) => head.indexOf(name));
  const stocks = {};
  const rank = {};
  let date = null;
  for (const row of rows.slice(at + 1)) {
    const symbol = symbolIn(row[symbolAt]);
    const order = seriesAt < 0 ? 0 : EQUITY_SERIES.indexOf(String(row[seriesAt]).trim().toUpperCase());
    const size = number(row[sizeAt]);
    if (!symbol || order < 0 || !(size > 0)) continue;
    if (!(rank[symbol] <= order)) [stocks[symbol], rank[symbol]] = [size, order];
    date ??= toIsoDate(row[dateAt]);
  }
  return { stocks, date };
}

const firstLines = (rows) => rows.filter((r) => r.some((c) => c.trim())).slice(0, 3).map((r) => r.join(',')).join(' / ').slice(0, 300);

/** What one added file holds: a margin report, share counts, or both. */
export function readUpload(buffer, fileName) {
  let files = [{ name: fileName, read: () => buffer }];
  if (isZip(buffer)) {
    const inside = unzip(buffer);
    if (inside.some((f) => f.name.startsWith('xl/'))) files = [];
    else files = inside.filter((f) => /\.csv$/i.test(f.name));
  }
  if (!files.length || /\.xlsx?$/i.test(fileName)) {
    throw new UploadError('That is an Excel file, or a zip with no CSV in it. In Excel, save it as CSV and add that, keeping the name.');
  }
  // PR.zip holds a dozen files, and only one of them matters.
  const named = files.filter((f) => /mcap|mrg|margin/i.test(f.name));
  const found = [];
  let seen = '';
  for (const file of named.length ? named : files) {
    const rows = parseCsv(file.read().toString('utf8'));
    seen ||= firstLines(rows);
    const shares = readShareRows(rows);
    const result = shares ? { type: 'shares', ...shares } : readMarginRows(rows, `${fileName} ${file.name}`);
    if (!result || !Object.keys(result.stocks).length) continue;
    result.type ??= 'margin';
    // The share file says its day in a column. For the margin report, NSE's file name is the surest.
    const named = dateInName(file.name.split('/').pop()) ?? dateInName(fileName);
    result.date = result.type === 'shares' ? (result.date ?? named) : (named ?? result.date);
    if (!result.date) throw new UploadError("Can't tell which day this file is for. Keep the name NSE gave it.");
    found.push(result);
  }
  if (!found.length) {
    throw new UploadError(`This isn't the margin trading report or the PR.zip. It starts: ${seen.replace(/[^\x20-\x7e]/g, ' ') || '(nothing)'}`);
  }
  return found;
}

const crores = (lakh) => `₹${Math.round(lakh / 100).toLocaleString('en-IN')} crore`;

/** Reads a file and saves what it holds, by day. */
export async function addUpload(store, buffer, fileName) {
  let found;
  try {
    found = readUpload(buffer, fileName);
  } catch (err) {
    if (err instanceof UploadError) throw err;
    throw new UploadError("The file can't be read. Download it again.");
  }
  const added = [];
  for (const { type, date, stocks, total } of found) {
    const record = { date, addedAt: new Date().toISOString(), fileName, stocks };
    await (type === 'margin' ? store.putMargin(record) : store.putShares(record));
    const sum = type === 'margin' && Object.values(stocks).reduce((s, [, lakh]) => s + (lakh ?? 0), 0);
    const off = total != null && Math.abs(sum - total) > Math.max(100, total * 0.01);
    added.push({
      type,
      date,
      stocks: Object.keys(stocks).length,
      warning: off ? `The stocks add up to ${crores(sum)}, but the report's own total is ${crores(total)}. Check a stock against the file.` : null,
    });
  }
  return added;
}

/** What has been added so far. */
export async function uploadStatus(store) {
  const latest = async (dates, read) => {
    if (!dates.length) return null;
    const record = await read(dates[0]);
    return record && { date: dates[0], stocks: Object.keys(record.stocks).length, days: dates.length };
  };
  return {
    margin: await latest(await store.marginDates(), (d) => store.getMargin(d)),
    shares: await latest(await store.shareDates(), (d) => store.getShares(d)),
  };
}

/** One stock's figures from the newest margin report, or null if none has been added. */
export async function marginFor(store, symbol) {
  const [date] = await store.marginDates();
  const report = date ? await store.getMargin(date) : null;
  if (!report) return null;
  const listed = Object.hasOwn(report.stocks, symbol);
  const [qty, amountLakh] = listed ? report.stocks[symbol] : [0, 0];
  // The share count from the report's day, or the nearest before it, so that a later split or
  // bonus can't distort the percent.
  const shareDates = await store.shareDates(); // newest first
  const sharesDate = shareDates.find((d) => d <= date) ?? shareDates.at(-1);
  const shares = sharesDate ? (await store.getShares(sharesDate))?.stocks[symbol] ?? null : null;
  return { date, listed, qty, amountLakh, shares, sharesDate: shares ? sharesDate : null, pct: shares ? (qty / shares) * 100 : null };
}
