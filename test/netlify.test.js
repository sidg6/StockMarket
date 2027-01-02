// The Netlify version: the API and the background job, with a stand-in for Netlify Blobs
// and the sample NSE server. The function files themselves only join these to Netlify.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startMockNse } from '../demo/mockNse.js';
import { MCAP, MTF, zip } from '../demo/nseFiles.js';
import { createHosted } from '../netlify/lib/hosted.js';
import passwordGate from '../netlify/edge-functions/password.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The four Blobs calls the app makes, kept in memory. `delay` makes each one a slow round trip. */
function fakeBlobs() {
  const data = new Map();
  const fake = {
    data,
    delay: 0,
    async get(key, { type }) {
      assert.equal(type, 'json');
      await sleep(fake.delay);
      return data.has(key) ? JSON.parse(data.get(key)) : null;
    },
    async setJSON(key, value) {
      await sleep(fake.delay);
      data.set(key, JSON.stringify(value));
    },
    async list({ prefix }) {
      return { blobs: [...data.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) };
    },
    async delete(key) {
      data.delete(key);
    },
  };
  return fake;
}

let nse;
let env;
const blobs = fakeBlobs();
const make = (options) => createHosted({ open: () => blobs, env, saveEveryMs: 5, ...options });
let hosted;

const SITE = 'https://breakout-desk.netlify.app';
const call = async (url, method = 'GET', body) => {
  const res = await hosted.api(new Request(SITE + url, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  return { status: res.status, headers: res.headers, body: res.headers.get('content-type').startsWith('application/json') ? await res.json() : await res.text() };
};
const job = (run, using = hosted) => using.run(new Request(`${SITE}/api/run`, { method: 'POST', body: JSON.stringify({ run }) }));
const scan = async (mode, count) => {
  const booked = await call('/api/scan', 'POST', { mode, count });
  assert.equal(booked.status, 200, JSON.stringify(booked.body));
  await job(booked.body.run);
  const { body } = await call('/api/status');
  assert.equal(body.scan.error, null);
  return body;
};
const requests = () => nse.mock.log.length;

before(async () => {
  nse = await startMockNse({ liveAhead: true, shapes: true });
  env = { NSE_EOD_URL: nse.eodUrl, NSE_LIVE_URL: nse.liveUrl, NSE_GAP_MS: '0' };
  hosted = make();
});

after(() => nse.close?.());

test('a new site shows as hosted, connected and empty', async () => {
  const { body } = await call('/api/status');
  assert.equal(body.hosted, true);
  assert.equal(body.scan.running, false);
  assert.equal(body.connection.eod.state, 'ok');
  assert.equal(body.connection.live.state, 'ok');
  assert.deepEqual([body.storage.symbols, body.storage.scans], [0, 0]);
  assert.equal((await call('/api/scan/latest')).body.scan, null);
});

test('a scan is booked by the API and done by the background job', async () => {
  const before = requests();
  const booked = await call('/api/scan', 'POST', { mode: 'quick' });
  assert.ok(booked.body.started && booked.body.run);
  assert.equal(requests(), before, 'booking asks NSE for nothing');

  const waiting = (await call('/api/status')).body.scan;
  assert.deepEqual([waiting.running, waiting.phase, waiting.mode], [true, 'Starting', 'quick']);
  assert.equal(waiting.run, undefined, 'the run number is not shown');
  assert.equal((await call('/api/scan', 'POST', { mode: 'full' })).status, 409);

  await job('some-other-number');
  assert.equal(requests(), before, 'only the booked job runs');
  await job(booked.body.run);
  const done = (await call('/api/status')).body.scan;
  assert.equal(done.running, false);
  assert.ok(done.finishedAt);
  assert.equal(done.error, null);
  assert.ok((await call('/api/quick/latest')).body.scan.stocks.length > 5);

  const again = requests();
  await job(booked.body.run);
  assert.equal(requests(), again, 'a finished job is not repeated');
});

test('a full scan reports progress and shows stocks as they arrive', async () => {
  blobs.delay = 8;
  const booked = await call('/api/scan', 'POST', { mode: 'full' });
  let finished = false;
  const running = job(booked.body.run).then(() => (finished = true));
  let early = null;
  let progress = null;
  while (!finished && !(early && progress)) {
    const { scan: now } = (await call('/api/status')).body;
    if (now.running && now.total && now.done) progress = now;
    const found = (await call('/api/scan/latest')).body.scan;
    if (found?.partial) early ??= found;
    await sleep(10);
  }
  await running;
  blobs.delay = 0;
  assert.ok(progress, 'progress was visible');
  assert.ok(early?.stocks.length > 0, 'stocks were visible before the scan was saved');
  const saved = (await call('/api/scan/latest')).body.scan;
  assert.equal(saved.partial, undefined);
  assert.ok(saved.stocks.length >= early.stocks.length);
  assert.equal(blobs.data.has('partial.json'), false);
});

test('the rest of the screens work from what is stored', async () => {
  await scan('patterns', 100);
  const patterns = (await call('/api/patterns')).body;
  assert.ok(patterns.rows.length > 10 && patterns.checked >= 60);

  const detail = (await call('/api/stock/DEMOGLASS')).body;
  assert.ok(detail.bars.length > 200);
  assert.ok(detail.patterns.some((p) => p.id === 'double-bottom'));

  let older = (await call('/api/stock/DEMOGLASS/older')).body;
  for (let i = 1; i < 10 && !older.complete; i++) older = (await call('/api/stock/DEMOGLASS/older')).body;
  assert.ok(older.complete && older.bars.length > 1000, 'older prices for week and month charts');

  assert.deepEqual((await call('/api/watchlist/TCS', 'PUT', {})).body.symbols, ['TCS']);
  assert.deepEqual((await call('/api/watchlist/TCS', 'DELETE', {})).body.symbols, []);
  assert.equal((await call('/api/settings', 'PUT', { minPrice: 75 })).body.settings.minPrice, 75);
  assert.equal((await call('/api/settings')).body.settings.minPrice, 75);
  assert.equal((await call('/api/history')).body.days.length, 1);
  assert.ok((await call('/api/market')).body.breadth.advances > 0);
  assert.equal((await call('/api/nothing')).status, 404);
});

test('history reads saved prices together, so it stays quick on hosted storage', async () => {
  const day = (await call('/api/history')).body.days[0];
  const scan = blobs.data.get(`scans/${day.date}.json`);
  for (const date of ['2001-01-01', '2001-01-02', '2001-01-03']) blobs.data.set(`scans/${date}.json`, scan);
  let open = 0;
  let most = 0;
  const { get } = blobs;
  blobs.get = async (key, options) => {
    most = Math.max(most, ++open);
    await sleep(5);
    open--;
    return get.call(blobs, key, options);
  };
  try {
    const { body } = await call('/api/history');
    assert.equal(body.days.length, 4);
    assert.ok(body.days[0].signals > 1);
    assert.deepEqual(body.days.map((d) => d.signals), Array(4).fill(body.days[0].signals));
    assert.ok(most > 1, `read one at a time (most at once: ${most})`);
    assert.ok(most <= 24, `too many reads at once: ${most}`);
  } finally {
    blobs.get = get;
    for (const date of ['2001-01-01', '2001-01-02', '2001-01-03']) blobs.data.delete(`scans/${date}.json`);
  }
});

test('the NSE margin files can be added, zipped or not', async () => {
  const add = async (name, body) => {
    const res = await hosted.api(new Request(`${SITE}/api/margin`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name) }, body }));
    assert.equal(res.status, 200);
    return res.json();
  };
  assert.equal((await add('mrg_trading_30122026.csv', MTF)).margin.stocks, 2);
  assert.equal((await add('PR301226.zip', zip({ 'MCAP30122026.csv': MCAP }))).shares.stocks, 2);
  assert.ok(blobs.data.has('margin/2026-12-30.json') && blobs.data.has('shares/2026-12-30.json'));
  assert.equal((await call('/api/stock/DEMOAUTO')).body.margin.pct, 5);
});

test('everything saved can be downloaded', async () => {
  const csv = await call('/api/export?type=csv');
  assert.match(csv.body, /^symbol,date,close/);

  const all = await call('/api/export');
  assert.match(all.headers.get('content-disposition'), /attachment/);
  assert.equal(all.body.scans.length, 1);
  assert.deepEqual([all.body.margin.length, all.body.shares.length], [1, 1]);
  assert.ok(all.body.prices.DEMOGLASS.bars.length > 200);
  assert.ok(all.body.olderPrices.DEMOGLASS.length > 500);
  assert.deepEqual(all.body.leftOut, { scans: 0, margin: 0, shares: 0, stocks: 0, older: 0 });
});

test('a scan near the time limit stops cleanly and says so', async () => {
  await call('/api/settings', 'PUT', {});
  const short = make({ runLimitMs: -1 });
  const booked = await call('/api/scan', 'POST', { mode: 'patterns', count: 100 });
  await job(booked.body.run, short);
  assert.equal((await call('/api/status')).body.scan.running, false);
  assert.match((await call('/api/patterns')).body.lastRun.warnings.join(' '), /time limit/);
});

test('a job that died is reported, and a new scan can be started', async () => {
  const old = Date.now() - 5 * 60 * 1000;
  blobs.data.set('progress.json', JSON.stringify({ running: true, mode: 'full', run: 'x', phase: 'Reading price history', done: 3, total: 9, heartbeat: old }));
  const { scan: seen } = (await call('/api/status')).body;
  assert.equal(seen.running, false);
  assert.match(seen.error, /stopped before it finished/);
  await scan('quick');
});

test('NSE being unreachable is shown, not hidden', async () => {
  const cut = createHosted({ open: () => fakeBlobs(), env: { NSE_EOD_URL: 'http://127.0.0.1:1/x', NSE_LIVE_URL: 'http://127.0.0.1:1/y' } });
  const body = await (await cut.api(new Request(`${SITE}/api/status`))).json();
  assert.equal(body.connection.eod.state, 'error');
  assert.match(body.connection.eod.message, /Could not reach/);
});

test('the optional password locks the site only when it is set', async () => {
  let password;
  globalThis.Netlify = { env: { get: () => password } };
  const visit = (header) => passwordGate(new Request(SITE, header ? { headers: { Authorization: header } } : {}));
  assert.equal(await visit(), undefined, 'no password set: straight through');
  password = 'open-sesame';
  assert.equal((await visit()).status, 401);
  assert.equal((await visit(`Basic ${btoa('me:wrong')}`)).status, 401);
  assert.equal(await visit(`Basic ${btoa('anyone:open-sesame')}`), undefined);
  assert.match((await visit()).headers.get('www-authenticate'), /Basic/);
  delete globalThis.Netlify;
});
