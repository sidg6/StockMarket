// Daily candles grouped into weekly or monthly ones. NSE's tools give nothing shorter than a day.

export const TIMEFRAMES = [
  { key: 'D', label: 'Day', unit: 'day' },
  { key: 'W', label: 'Week', unit: 'week' },
  { key: 'M', label: 'Month', unit: 'month' },
];

/** The Monday that starts the week of this date. */
function weekOf(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

const PERIOD = { W: weekOf, M: (iso) => iso.slice(0, 7) };

/**
 * A weekly or monthly candle opens with its first session and closes with its last.
 * `date` is its last session and `from` its first, so the candle still forming is dated today.
 */
export function toTimeframe(bars, timeframe) {
  const periodOf = PERIOD[timeframe];
  if (!periodOf) return bars;
  const out = [];
  let current = null;
  for (const b of bars) {
    const period = periodOf(b.date);
    if (period !== current) {
      current = period;
      out.push({ date: b.date, from: b.date, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume, live: Boolean(b.live) });
    } else {
      const candle = out.at(-1);
      candle.date = b.date;
      candle.high = Math.max(candle.high, b.high);
      candle.low = Math.min(candle.low, b.low);
      candle.close = b.close;
      candle.volume += b.volume;
      candle.live ||= Boolean(b.live);
    }
  }
  return out;
}
