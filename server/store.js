// Everything fetched is kept as plain JSON files, so it can be read, backed up or moved.
//   data/bars/SYMBOL.json       daily prices and corporate actions
//   data/older/SYMBOL.json      earlier prices, for stocks looked at on a week or month chart
//   data/scans/DATE.json        that day's scan results
//   data/market/DATE.json       that day's full market list
//   data/margin/DATE.json       margin funding by stock, from NSE files added on the Data tab
//   data/shares/DATE.json       each company's number of shares, from the same place
//   data/quick.json             the latest quick scan
//   data/patterns.json          when the pattern screens last downloaded prices
//   data/breadth.json           advances and declines by day
//   data/watchlist.json, settings.json

import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const STORE_READS = 24; // how many saved records to read at once

export class Store {
  #writes = 0;
  #queue = Promise.resolve();

  constructor(dir) {
    this.dir = dir;
  }

  // Only read, write and names touch the disk, so another kind of storage replaces just these three.
  async read(file, fallback) {
    try {
      return JSON.parse(await readFile(path.join(this.dir, file), 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return fallback;
      if (err instanceof SyntaxError) {
        // Keep the damaged file for inspection instead of silently overwriting it.
        const full = path.join(this.dir, file);
        await rename(full, `${full}.corrupt`);
        return fallback;
      }
      throw err;
    }
  }

  async write(file, value) {
    const full = path.join(this.dir, file);
    await mkdir(path.dirname(full), { recursive: true });
    const temp = `${full}.${process.pid}.${++this.#writes}.tmp`;
    await writeFile(temp, JSON.stringify(value));
    await rename(temp, full);
  }

  /** The JSON files in a folder, without ".json". */
  async names(folder) {
    try {
      const files = await readdir(path.join(this.dir, folder));
      return files.filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5));
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  async #dates(folder) {
    return (await this.names(folder)).filter((n) => DATE_RE.test(n)).sort().reverse();
  }

  getSymbol(symbol) {
    return this.read(`bars/${encodeURIComponent(symbol)}.json`, null);
  }

  putSymbol(symbol, record) {
    return this.write(`bars/${encodeURIComponent(symbol)}.json`, record);
  }

  /** Prices from before the stored year. Kept apart, so scans and screens read no more than they need. */
  getOlder(symbol) {
    return this.read(`older/${encodeURIComponent(symbol)}.json`, null);
  }

  putOlder(symbol, record) {
    return this.write(`older/${encodeURIComponent(symbol)}.json`, record);
  }

  async olderSymbols() {
    return (await this.names('older')).map((n) => decodeURIComponent(n)).sort();
  }

  scanDates() {
    return this.#dates('scans');
  }

  getScan(date) {
    return DATE_RE.test(date) ? this.read(`scans/${date}.json`, null) : Promise.resolve(null);
  }

  async latestScan() {
    const [date] = await this.scanDates();
    return date ? this.getScan(date) : null;
  }

  putScan(scan) {
    return this.write(`scans/${scan.date}.json`, scan);
  }

  getQuick() {
    return this.read('quick.json', null);
  }

  putQuick(result) {
    return this.write('quick.json', result);
  }

  getPatternScan() {
    return this.read('patterns.json', null);
  }

  putPatternScan(result) {
    return this.write('patterns.json', result);
  }

  getMarket(date) {
    return DATE_RE.test(date) ? this.read(`market/${date}.json`, []) : Promise.resolve([]);
  }

  putMarket(date, rows) {
    return this.write(`market/${date}.json`, rows);
  }

  marginDates() {
    return this.#dates('margin');
  }

  getMargin(date) {
    return DATE_RE.test(date) ? this.read(`margin/${date}.json`, null) : Promise.resolve(null);
  }

  putMargin(report) {
    return this.write(`margin/${report.date}.json`, report);
  }

  shareDates() {
    return this.#dates('shares');
  }

  getShares(date) {
    return DATE_RE.test(date) ? this.read(`shares/${date}.json`, null) : Promise.resolve(null);
  }

  putShares(counts) {
    return this.write(`shares/${counts.date}.json`, counts);
  }

  getBreadth() {
    return this.read('breadth.json', {});
  }

  putBreadth(entry) {
    return this.#serial(async () => this.write('breadth.json', { ...(await this.getBreadth()), [entry.date]: entry }));
  }

  getWatchlist() {
    return this.read('watchlist.json', []);
  }

  setWatched(symbol, watched) {
    return this.#serial(async () => {
      const list = new Set(await this.getWatchlist());
      if (watched) list.add(symbol);
      else list.delete(symbol);
      const next = [...list].sort();
      await this.write('watchlist.json', next);
      return next;
    });
  }

  getSettings() {
    return this.read('settings.json', {});
  }

  putSettings(settings) {
    return this.write('settings.json', settings);
  }

  async symbols() {
    return (await this.names('bars')).map((n) => decodeURIComponent(n)).sort();
  }

  async stats() {
    return {
      folder: this.dir,
      symbols: (await this.symbols()).length,
      scans: (await this.scanDates()).length,
      marketDays: (await this.#dates('market')).length,
    };
  }

  #serial(task) {
    const run = this.#queue.then(task);
    this.#queue = run.catch(() => {});
    return run;
  }
}
