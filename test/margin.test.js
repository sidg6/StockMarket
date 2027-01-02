// Margin funding: reading NSE's two files, adding them, and the figure on the stock page.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startMockNse } from '../demo/mockNse.js';
import { loadConfig } from '../server/config.js';
import { startServer } from '../server/index.js';
import { dateInName, parseCsv, readUpload, UploadError } from '../server/margin.js';
import { MCAP, MTF, zip } from '../demo/nseFiles.js';

const read = (name, content) => readUpload(Buffer.from(content), name);

test('CSV cells may be quoted', () => {
  assert.deepEqual(parseCsv('\ufeffa,"b,1","say ""hi"""\r\n\r\nc,,\r\n'), [['a', 'b,1', 'say "hi"'], [''], ['c', '', '']]);
});

test('the day is read from the file name', () => {
  assert.equal(dateInName('PR301226.zip'), '2026-12-30');
  assert.equal(dateInName('mrg_trading_31052022.csv'), '2022-05-31');
  assert.equal(dateInName('Margintrdg_310522.zip'), '2022-05-31');
  assert.equal(dateInName('mrg_trading_31052022 (1).csv'), '2022-05-31');
  assert.equal(dateInName('report.csv'), null);
  assert.equal(dateInName('file_99999999.csv'), null);
});

test("the margin report gives each stock's funded shares and the money lent", () => {
  const [report] = read('mrg_trading_30122026.csv', MTF);
  assert.equal(report.type, 'margin');
  assert.equal(report.date, '2026-12-30');
  assert.deepEqual(report.stocks, { DEMOAUTO: [1200000, 900], 'M&M': [5000, 250] });
  assert.equal(report.total, 1150);
  // The same, zipped, and with the day only inside the file.
  assert.deepEqual(read('mrg.zip', zip({ 'mrg_trading_30122026.csv': MTF }))[0].stocks, report.stocks);
  assert.equal(read('margin report.csv', `Margin Trading Disclosure as on 29-Dec-2026\n${MTF}`)[0].date, '2026-12-29');
});

test('in a corrected report the right-hand block counts', () => {
  const two = [
    'Original,,,,,Revised,,,',
    'Total outstanding at the end of the day,,,500,,Total outstanding at the end of the day,,,700',
    'Symbol,Name,Qty financed (No. of Shares),Amt financed (Rs. In Lakhs),,Symbol,Name,Qty financed (No. of Shares),Amt financed (Rs. In Lakhs)',
    'DEMOAUTO,Demo Auto,10,400,,DEMOAUTO,Demo Auto,20,600',
    'DEMOBANK,Demo Bank,5,100,,DEMOBANK,Demo Bank,5,100',
  ].join('\n');
  const [report] = read('mrg_trading_30122026.csv', two);
  assert.deepEqual(report.stocks, { DEMOAUTO: [20, 600], DEMOBANK: [5, 100] });
  assert.equal(report.total, 700);
});

test('share counts come from the mcap file inside PR.zip', () => {
  const found = read('PR301226.zip', zip({
    'Pr301226.csv': 'MKT,SERIES,SYMBOL,SECURITY,NET_TRDVAL,NET_TRDQTY\nN,EQ,DEMOAUTO,Demo Auto,100,5\n',
    'MCAP30122026.csv': MCAP,
    'readme.txt': 'not a table',
  }));
  assert.equal(found.length, 1);
  assert.equal(found[0].type, 'shares');
  assert.equal(found[0].date, '2026-12-30');
  // The bond listed under the same symbol is left out.
  assert.deepEqual(found[0].stocks, { DEMOAUTO: 24000000, DEMOBANK: 5000000 });
});

test('a wrong file is refused, and the message says what it was', () => {
  const refused = (name, content, expected) => assert.throws(() => read(name, content), (err) => err instanceof UploadError && expected.test(err.message));
  refused('bhav.csv', 'SYMBOL,SERIES,TTL_TRD_QNTY,TURNOVER_LACS\nTCS,EQ,5,1\n', /isn't the margin trading report.*SYMBOL,SERIES/);
  refused('report.xlsx', zip({ 'xl/workbook.xml': '<x/>' }), /save it as CSV/);
  refused('mrg_trading.csv', MTF, /which day/);
  refused('notes.csv', 'hello\n', /It starts: hello/);
});

let nse;
let app;
let base;
let dir;
before(async () => {
  nse = await startMockNse({ liveAhead: true });
  dir = await mkdtemp(path.join(os.tmpdir(), 'margin-'));
  app = await startServer({ ...loadConfig([], {}), port: 0, dataDir: dir, eodUrl: nse.eodUrl, liveUrl: nse.liveUrl, gapMs: 0 });
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => {
  app.server.close();
  app.server.closeAllConnections();
  await rm(dir, { recursive: true, force: true });
});

const get = async (url) => (await fetch(base + url)).json();
const add = async (name, content, headers = { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name) }) => {
  const res = await fetch(`${base}/api/margin`, { method: 'POST', headers, body: content });
  return { status: res.status, body: await res.json() };
};

test('added files put the funded percent on the stock page', async () => {
  assert.deepEqual(await get('/api/margin'), { margin: null, shares: null });
  assert.equal((await get('/api/stock/DEMOAUTO')).margin, null);

  // A web page elsewhere could send these two without asking first, so they are refused.
  assert.equal((await add('mrg.csv', MTF, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await add('mrg.csv', MTF, { 'Content-Type': 'application/octet-stream' })).status, 415);

  const margin = await add('mrg_trading_30122026.csv', MTF);
  assert.equal(margin.status, 200);
  assert.deepEqual(margin.body.added, [{ type: 'margin', date: '2026-12-30', stocks: 2, warning: null }]);
  assert.equal(margin.body.shares, null);
  let detail = await get('/api/stock/DEMOAUTO');
  assert.deepEqual(detail.margin, { date: '2026-12-30', listed: true, qty: 1200000, amountLakh: 900, shares: null, sharesDate: null, pct: null });

  const counts = await add('PR301226.zip', zip({ 'MCAP30122026.csv': MCAP }));
  assert.deepEqual(counts.body.shares, { date: '2026-12-30', stocks: 2, days: 1 });
  detail = await get('/api/stock/DEMOAUTO');
  assert.equal(detail.margin.pct, 5);
  assert.equal(detail.margin.shares, 24000000);
  // A stock the report doesn't list has nothing funded.
  const other = (await get('/api/stock/DEMOBANK')).margin;
  assert.deepEqual([other.listed, other.qty, other.pct], [false, 0, 0]);

  const wrong = await add('x.csv', 'hello');
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.error, /isn't the margin trading report/);
  assert.equal((await add('broken.zip', zip({ 'a.csv': MTF }).subarray(0, 60))).status, 400);

  const all = await get('/api/export');
  assert.equal(all.margin[0].stocks.DEMOAUTO[0], 1200000);
  assert.equal(all.shares[0].stocks.DEMOBANK, 5000000);
});

test("the share count used is the one from the report's day, not a later one", async () => {
  await add('PR050127.zip', zip({ 'MCAP05012027.csv': MCAP.replaceAll('30 Dec 2026', '05 Jan 2027').replace('24000000', '48000000') }));
  assert.equal((await get('/api/stock/DEMOAUTO')).margin.pct, 5, 'a split after the report does not halve the figure');
  const report = await add('mrg_trading_05012027.csv', MTF.replace('900.00', '9000.00'));
  assert.match(report.body.added[0].warning, /₹93 crore.*₹12 crore/);
  const { margin } = await get('/api/stock/DEMOAUTO');
  assert.deepEqual([margin.date, margin.sharesDate, margin.pct], ['2027-01-05', '2027-01-05', 2.5]);
});
