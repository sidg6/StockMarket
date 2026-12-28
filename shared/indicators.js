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

/** Wilder's RSI over closing prices. */
export function rsi(closes, n = 14) {
  if (closes.length <= n) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

/** Average true range as a percentage of the latest close. */
export function atrPct(bars, n = 14) {
  if (bars.length <= n) return null;
  const ranges = [];
  for (let i = 1; i < bars.length; i++) {
    const { high, low } = bars[i];
    const prev = bars[i - 1].close;
    ranges.push(Math.max(high - low, Math.abs(high - prev), Math.abs(low - prev)));
  }
  let atr = mean(ranges.slice(0, n));
  for (let i = n; i < ranges.length; i++) atr = (atr * (n - 1) + ranges[i]) / n;
  return (atr / bars.at(-1).close) * 100;
}
