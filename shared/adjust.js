// NSE's history is raw bhavcopy data: splits and bonus issues are NOT adjusted.
// Without this step a 1:5 split looks like an 80% crash and breaks every average.

const SHARE_ACTION = /split|sub-?\s?division|bonus|consolidat/i;

/** Read the price multiplier out of NSE's free-text purpose line. */
export function parsePurpose(text) {
  let m = text.match(/bonus[^0-9]*(\d+)\s*:\s*(\d+)/i);
  if (m) return Number(m[2]) / (Number(m[1]) + Number(m[2]));
  m = text.match(/from\s*(?:r[se]|₹|inr)\.?\s*([\d.]+).*?\bto\s*(?:r[se]|₹|inr)\.?\s*([\d.]+)/i);
  if (m) return parseFloat(m[2]) / parseFloat(m[1]);
  return null;
}

/** Multiplier to apply to prices before the ex-date, or null if the action doesn't change share count. */
export function shareMultiplier(action) {
  const text = `${action.type ?? ''} ${action.purpose ?? ''}`;
  if (!SHARE_ACTION.test(text)) return null;
  let f = action.factor;
  if (!(f > 0) || Math.abs(f - 1) < 1e-9) f = parsePurpose(text);
  if (!(f > 0)) return null;
  // A factor can be quoted either way round (5 or 0.2). Splits and bonuses lower the price.
  return /consolidat/i.test(text) ? Math.max(f, 1 / f) : Math.min(f, 1 / f);
}

/**
 * A split or bonus shows up as a jump from one day's close to the next day's open.
 * Where there is no jump there is nothing to adjust, so NSE does not need to be asked.
 */
export function hasPriceGap(bars) {
  return bars.some((bar, i) => {
    if (i === 0) return false;
    const ratio = (bar.open || bar.close) / bars[i - 1].close;
    return ratio < 0.95 || ratio > 1.3;
  });
}

export function adjustBars(bars, actions = [], { checkLast = 260 } = {}) {
  const out = bars.map((b) => ({ ...b }));
  const events = new Map();
  for (const action of actions) {
    const multiplier = shareMultiplier(action);
    if (multiplier && multiplier !== 1) events.set(`${action.exDate}|${multiplier}`, { ...action, multiplier });
  }

  const applied = [];
  for (const event of [...events.values()].sort((a, b) => a.exDate.localeCompare(b.exDate))) {
    const i = out.findIndex((b) => b.date >= event.exDate);
    if (i <= 0) continue;
    const observed = (out[i].open || out[i].close) / out[i - 1].close;
    // Rescale only if the raw series really shows the gap, so nothing is adjusted twice.
    if (Math.abs(Math.log(observed / event.multiplier)) > Math.abs(Math.log(observed))) continue;
    for (let j = 0; j < i; j++) {
      const b = out[j];
      for (const key of ['open', 'high', 'low', 'close', 'prevClose']) {
        if (b[key] != null) b[key] *= event.multiplier;
      }
      b.volume /= event.multiplier;
    }
    out[i].prevClose = out[i - 1].close;
    applied.push(event);
  }

  const warnings = [];
  for (let i = Math.max(1, out.length - checkLast); i < out.length; i++) {
    const ratio = out[i].close / out[i - 1].close;
    if (ratio < 0.65 || ratio > 1.6) {
      warnings.push(`Unexplained price jump on ${out[i].date}. Check for a corporate action.`);
    }
  }
  return { bars: out, applied, warnings };
}
