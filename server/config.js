import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A host that bundles the server may not say where this file is.
export const ROOT = import.meta.url ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..') : process.cwd();

export function loadConfig(argv = process.argv.slice(2), env = process.env) {
  const flag = (name) => argv.includes(`--${name}`);
  const value = (name) => (flag(name) ? argv[argv.indexOf(`--${name}`) + 1] : undefined);
  const demo = flag('demo') || env.DEMO === '1';
  return {
    demo,
    dev: flag('dev'),
    port: Number(value('port') ?? env.PORT ?? 8787),
    host: value('host') ?? env.HOST ?? '127.0.0.1',
    // Sample data is kept apart so it can never mix with real NSE data.
    dataDir: demo ? path.join(ROOT, 'data-demo') : path.resolve(env.DATA_DIR ?? path.join(ROOT, 'data')),
    eodUrl: env.NSE_EOD_URL ?? 'https://mcp.nseindia.in/bhavcopy/cm/mcp',
    liveUrl: env.NSE_LIVE_URL ?? 'https://mcp.nseindia.in/cmmkt/mcp',
    concurrency: Number(env.NSE_CONCURRENCY ?? 3),
    gapMs: Number(env.NSE_GAP_MS ?? 200),
    historyMonths: Number(env.HISTORY_MONTHS ?? 12),
    autoScan: flag('auto-scan') || env.AUTO_SCAN === '1',
  };
}
