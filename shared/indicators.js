export const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;

export function smaSeries(values, n) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

export const sma = (values, n) => smaSeries(values, n).at(-1) ?? null;

/** Exponential average, started from the simple average of the first n values. */
export function emaSeries(values, n) {
  const out = new Array(values.length).fill(null);
  if (values.length < n) return out;
  let value = mean(values.slice(0, n));
  out[n - 1] = value;
  for (let i = n; i < values.length; i++) {
    value += (values[i] - value) * (2 / (n + 1));
    out[i] = value;
  }
  return out;
}

/** Wilder's RSI over closing prices, for every candle that has n changes before it. */
export function rsiSeries(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (i <= n) {
      gain += Math.max(d, 0) / n;
      loss += Math.max(-d, 0) / n;
    } else {
      gain = (gain * (n - 1) + Math.max(d, 0)) / n;
      loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    }
    if (i >= n) out[i] = loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export const rsi = (closes, n = 14) => rsiSeries(closes, n).at(-1) ?? null;

/** Wilder's average true range: the usual size of a candle, gaps included. */
export function atrSeries(bars, n = 14) {
  const out = new Array(bars.length).fill(null);
  let atr = 0;
  for (let i = 1; i < bars.length; i++) {
    const { high, low } = bars[i];
    const prev = bars[i - 1].close;
    const range = Math.max(high - low, Math.abs(high - prev), Math.abs(low - prev));
    atr = i <= n ? atr + range / n : (atr * (n - 1) + range) / n;
    if (i >= n) out[i] = atr;
  }
  return out;
}

/** Average true range as a percentage of the latest close. */
export function atrPct(bars, n = 14) {
  const atr = atrSeries(bars, n).at(-1) ?? null;
  return atr === null ? null : (atr / bars.at(-1).close) * 100;
}

/** Bollinger Bands: the average, and `k` standard deviations on each side of it. */
export function bollingerSeries(values, n = 20, k = 2) {
  return smaSeries(values, n).map((mid, i) => {
    if (mid === null) return null;
    let sum = 0;
    for (let j = i - n + 1; j <= i; j++) sum += (values[j] - mid) ** 2;
    const spread = k * Math.sqrt(sum / n);
    return { mid, upper: mid + spread, lower: mid - spread };
  });
}

/** MACD: the fast average less the slow one, its own average (signal), and the gap between them. */
export function macdSeries(values, fast = 12, slow = 26, signal = 9) {
  const quick = emaSeries(values, fast);
  const steady = emaSeries(values, slow);
  const line = values.map((_, i) => (quick[i] === null || steady[i] === null ? null : quick[i] - steady[i]));
  const start = line.findIndex((v) => v !== null);
  const smooth = new Array(values.length).fill(null);
  if (start >= 0) emaSeries(line.slice(start), signal).forEach((v, i) => (smooth[start + i] = v));
  return line.map((macd, i) => (macd === null ? null : { macd, signal: smooth[i], hist: smooth[i] === null ? null : macd - smooth[i] }));
}

/**
 * Supertrend: a trailing line `k` average ranges from the middle of the candle.
 * It runs below price while price is rising and above it while price is falling.
 */
export function supertrendSeries(bars, n = 10, k = 3) {
  const atr = atrSeries(bars, n);
  const out = new Array(bars.length).fill(null);
  let upper = null;
  let lower = null;
  let up = true;
  for (let i = 0; i < bars.length; i++) {
    if (atr[i] === null) continue;
    const { high, low, close } = bars[i];
    const middle = (high + low) / 2;
    const above = middle + k * atr[i];
    const below = middle - k * atr[i];
    if (upper === null) {
      upper = above;
      lower = below;
      up = close >= middle;
    } else {
      // A band only tightens, until price has closed beyond it.
      const before = bars[i - 1].close;
      upper = above < upper || before > upper ? above : upper;
      lower = below > lower || before < lower ? below : lower;
      if (up && close < lower) up = false;
      else if (!up && close > upper) up = true;
    }
    out[i] = { value: up ? lower : upper, up };
  }
  return out;
}
