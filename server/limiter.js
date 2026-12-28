export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** At most `concurrency` calls in flight, with `gapMs` between starts. NSE's server is free and shared. */
export function createLimiter(concurrency, gapMs) {
  const queue = [];
  let active = 0;
  let lastStart = 0;
  let timer = null;

  const pump = () => {
    if (timer || active >= concurrency || !queue.length) return;
    const wait = lastStart + gapMs - Date.now();
    if (wait > 0) {
      timer = setTimeout(() => {
        timer = null;
        pump();
      }, wait);
      return;
    }
    const { task, resolve, reject } = queue.shift();
    active++;
    lastStart = Date.now();
    Promise.resolve()
      .then(task)
      .then(resolve, reject)
      .finally(() => {
        active--;
        pump();
      });
    pump();
  };

  return (task) =>
    new Promise((resolve, reject) => {
      queue.push({ task, resolve, reject });
      pump();
    });
}

export async function withRetry(task, { tries = 3, baseMs = 800 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (err) {
      if (attempt >= tries || !err.transient) throw err;
      await sleep(baseMs * 2 ** (attempt - 1) + Math.random() * 250);
    }
  }
}

export async function mapLimit(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await task(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
