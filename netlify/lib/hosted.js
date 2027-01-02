// The app on Netlify. A function cannot keep running between requests, so the work is split:
//   api  answers the screen, using the same routes as the local server (server/app.js)
//   run  does one scan as a background job and notes its progress for api to read
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { createApp } from '../../server/app.js';
import { loadConfig } from '../../server/config.js';
import { createLimiter, mapLimit } from '../../server/limiter.js';
import { McpClient } from '../../server/mcpClient.js';
import { NseData } from '../../server/nse.js';
import { Scanner } from '../../server/scanner.js';
import { STORE_READS } from '../../server/store.js';
import { BlobStore } from './blobStore.js';

const RUN_LIMIT_MS = 12 * 60 * 1000; // Netlify stops a background function at 15 minutes
const SILENT_MS = 90 * 1000; // a scan that has not reported for this long has died
const CLAIM_MS = 15 * 1000; // a job heard from this recently is still being done
const EXPORT_LIMIT = 18e6; // a streamed reply can be 20 MB
const IDLE = { running: false, phase: '', done: 0, total: 0, secondsLeft: null, error: null, finishedAt: null };

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

/** Runs a web request through the same routes the local server uses. */
async function viaLocalRoutes(handle, request) {
  const url = new URL(request.url);
  const body = request.method === 'GET' ? [] : [Buffer.from(await request.arrayBuffer())];
  const headers = Object.fromEntries(request.headers);
  delete headers['accept-encoding']; // Netlify compresses replies itself
  const req = Object.assign(Readable.from(body), { method: request.method, url: url.pathname + url.search, headers });
  return new Promise((resolve, reject) => {
    const res = {
      writeHead(status, replyHeaders) {
        this.status = status;
        this.headers = replyHeaders;
      },
      end(data) {
        resolve(new Response(data, { status: this.status, headers: this.headers }));
      },
    };
    handle(req, res).catch(reject);
  });
}

function within(ms, promise) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer from NSE in ${ms / 1000} seconds`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

export function createHosted({ open, env = process.env, saveEveryMs = 2000, runLimitMs = RUN_LIMIT_MS }) {
  const config = { ...loadConfig([], env), demo: false, dev: false, host: '0.0.0.0' };
  const store = new BlobStore(open);
  const clients = { eod: new McpClient(config.eodUrl), live: new McpClient(config.liveUrl) };
  const nse = new NseData({ ...clients, limit: createLimiter(config.concurrency, config.gapMs) });

  async function readProgress() {
    const saved = await store.read('progress.json', null);
    if (!saved) return { ...IDLE };
    if (saved.running && Date.now() - saved.heartbeat > SILENT_MS) {
      return { ...saved, running: false, finishedAt: new Date(saved.heartbeat).toISOString(), error: 'The scan stopped before it finished. Start it again.' };
    }
    return saved;
  }

  // Starting a scan here only books it. The screen then calls the background function to do it.
  const scanner = new Scanner({ nse, store, config });
  scanner.start = async (mode, { count }) => {
    if ((await readProgress()).running) return false;
    const run = randomUUID();
    await store.write('progress.json', { ...IDLE, running: true, mode, count, run, claimed: false, phase: 'Starting', heartbeat: Date.now() });
    return { run };
  };
  // No clients are handed over, so the routes don't check NSE on their own: status does that below.
  const handle = createApp({ config, store, nse, scanner, clients: {} });

  async function connection() {
    const saved = await store.read('connection.json', null);
    const ok = saved && Object.values(saved.servers).every((s) => s.state === 'ok');
    if (saved && Date.now() - saved.at < (ok ? 10 : 1) * 60000) return saved.servers;
    const servers = Object.fromEntries(await Promise.all(Object.entries(clients).map(async ([name, client]) => {
      try {
        return [name, { state: 'ok', tools: (await within(8000, client.listTools())).length }];
      } catch (err) {
        return [name, { state: 'error', message: err.message }];
      }
    })));
    await store.write('connection.json', { at: Date.now(), servers });
    return servers;
  }

  let storage = null;
  async function storageStats(finishedAt) {
    if (!storage || storage.finishedAt !== finishedAt || Date.now() - storage.at > 60000) {
      storage = { finishedAt, at: Date.now(), value: await store.stats() };
    }
    return storage.value;
  }

  async function status() {
    const { run, claimed, heartbeat, count, ...scan } = await readProgress();
    return { demo: false, hosted: true, connection: await connection(), scan, storage: await storageStats(scan.finishedAt) };
  }

  /**
   * Everything saved, sent piece by piece, the older prices for the long charts last.
   * What would not fit in one reply is counted, not silently lost.
   */
  async function* everything() {
    const head = { exportedAt: new Date().toISOString(), watchlist: await store.getWatchlist(), settings: await store.getSettings(), breadth: await store.getBreadth() };
    let size = 0;
    const left = { scans: 0, margin: 0, shares: 0, stocks: 0, older: 0 };
    const piece = (text) => {
      size += Buffer.byteLength(text);
      return text;
    };
    const fits = (text, limit) => size + Buffer.byteLength(text) <= limit;

    // One record a day, newest first, until the reply is as full as `limit` allows.
    async function* byDay(name, dates, get, limit) {
      yield piece(`,"${name}":[`);
      for (const [i, date] of dates.entries()) {
        const text = `${i ? ',' : ''}${JSON.stringify(await get(date))}`;
        if (!fits(text, limit)) {
          left[name] = dates.length - i; // older ones are not even read
          break;
        }
        yield piece(text);
      }
      yield piece(']');
    }

    yield piece(JSON.stringify(head).slice(0, -1));
    yield* byDay('scans', await store.scanDates(), (d) => store.getScan(d), EXPORT_LIMIT / 2);
    yield* byDay('margin', await store.marginDates(), (d) => store.getMargin(d), EXPORT_LIMIT * 0.6);
    yield* byDay('shares', await store.shareDates(), (d) => store.getShares(d), EXPORT_LIMIT * 0.65);

    yield piece(',"prices":{');
    let first = true;
    const symbols = await store.symbols();
    for (let i = 0; i < symbols.length; i += STORE_READS) {
      const batch = symbols.slice(i, i + STORE_READS);
      const records = await mapLimit(batch, STORE_READS, (symbol) => store.getSymbol(symbol));
      for (const [j, symbol] of batch.entries()) {
        const text = `${first ? '' : ','}${JSON.stringify(symbol)}:${JSON.stringify(records[j])}`;
        if (!fits(text, EXPORT_LIMIT)) left.stocks++;
        else {
          first = false;
          yield piece(text);
        }
      }
    }
    yield piece('},"olderPrices":{');
    first = true;
    const older = await store.olderSymbols();
    for (let i = 0; i < older.length; i += STORE_READS) {
      const batch = older.slice(i, i + STORE_READS);
      const records = await mapLimit(batch, STORE_READS, (symbol) => store.getOlder(symbol));
      for (const [j, symbol] of batch.entries()) {
        const text = `${first ? '' : ','}${JSON.stringify(symbol)}:${JSON.stringify(records[j].bars)}`;
        if (!fits(text, EXPORT_LIMIT)) left.older++;
        else {
          first = false;
          yield piece(text);
        }
      }
    }
    yield `},"leftOut":${JSON.stringify(left)}}`;
  }

  function download() {
    const parts = everything();
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      async pull(controller) {
        const { value, done } = await parts.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(value));
      },
    });
    return new Response(body, {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="breakout-desk-data.json"' },
    });
  }

  async function api(request) {
    const url = new URL(request.url);
    try {
      if (request.method === 'GET') {
        if (url.pathname === '/api/status') return json(await status());
        if (url.pathname === '/api/export' && url.searchParams.get('type') !== 'csv') return download();
        // Stocks analysed so far, shown until the first full scan is saved.
        if (url.pathname === '/api/scan/latest') scanner.partial = (await readProgress()).running ? await store.read('partial.json', null) : null;
      }
      return await viaLocalRoutes(handle, request);
    } catch (err) {
      console.error(err);
      return json({ error: `Something went wrong: ${err.message}` }, 500);
    }
  }

  /** The background job. It never throws: Netlify would run a failed job again. */
  async function run(request) {
    try {
      const { run: id } = await request.json();
      const booked = await store.read('progress.json', null);
      if (!booked?.running || booked.run !== id) return; // nothing is booked under this number
      if (booked.claimed && Date.now() - booked.heartbeat < CLAIM_MS) return; // already being done

      const job = new Scanner({ nse, store, config });
      job.deadline = Date.now() + runLimitMs;
      let writes = Promise.resolve();
      let shown = 0;
      // One write after another, so an older note can never land on top of a newer one.
      const note = () => {
        writes = writes.then(async () => {
          const found = job.partial?.stocks.length ?? 0;
          if (found !== shown) {
            await store.write('partial.json', job.partial);
            shown = found;
          }
          await store.write('progress.json', { ...job.progress, count: booked.count, run: id, claimed: true, heartbeat: Date.now() });
        }).catch((err) => console.warn(`Progress not saved: ${err.message}`));
        return writes;
      };

      job.start(booked.mode, { count: booked.count });
      await note();
      const timer = setInterval(note, saveEveryMs);
      try {
        await job.current;
      } finally {
        clearInterval(timer);
        await note();
        await store.remove('partial.json');
      }
    } catch (err) {
      console.error(err);
    }
  }

  return { api, run, store };
}
