import { rm } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { istNow, todayIst } from './dates.js';
import { createLimiter } from './limiter.js';
import { McpClient } from './mcpClient.js';
import { NseData } from './nse.js';
import { Scanner } from './scanner.js';
import { Store } from './store.js';

export async function startServer(config = loadConfig()) {
  if (config.demo) {
    const { startMockNse } = await import('../demo/mockNse.js');
    Object.assign(config, await startMockNse({ shapes: true }));
    await rm(config.dataDir, { recursive: true, force: true }); // always data-demo/, never real data
  }
  const store = new Store(config.dataDir);
  const clients = { eod: new McpClient(config.eodUrl), live: new McpClient(config.liveUrl) };
  const nse = new NseData({ ...clients, limit: createLimiter(config.concurrency, config.demo ? 0 : config.gapMs) });
  const scanner = new Scanner({ nse, store, config });
  const server = http.createServer(createApp({ config, store, nse, scanner, clients }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, resolve);
  });

  // Sample data is ready straight away; real scans start when you press the button.
  if (config.demo) {
    const { seedDemo } = await import('../demo/seed.js');
    await seedDemo(store, config.mock.market);
    scanner.start('quick');
    await scanner.current;
    scanner.start('full');
  }
  if (config.autoScan) scheduleDailyScan(scanner);
  return { server, scanner, store, nse };
}

/** Once every weekday evening, after NSE publishes the day's final numbers. */
function scheduleDailyScan(scanner) {
  let lastRun = null;
  setInterval(() => {
    const now = istNow();
    const weekday = now.getUTCDay() >= 1 && now.getUTCDay() <= 5;
    if (weekday && now.getUTCHours() >= 19 && lastRun !== todayIst() && scanner.start()) lastRun = todayIst();
  }, 5 * 60 * 1000);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = loadConfig();
  startServer(config)
    .then(async () => {
      console.log(`Breakout Desk is running at http://localhost:${config.port}${config.demo ? '  (sample data)' : ''}`);
      console.log(`Data is saved in ${config.dataDir}`);
      if (config.dev) {
        const { context } = await import('esbuild');
        const { buildOptions } = await import('../build.mjs');
        await (await context(buildOptions({ dev: true }))).watch();
      }
    })
    .catch((err) => {
      console.error(err.code === 'EADDRINUSE' ? `Port ${config.port} is busy. Try: node server/index.js --port 8788` : err.message);
      process.exit(1);
    });
}
