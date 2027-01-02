// Automatic support and resistance, from where price turned before.
//
// - A swing high is a candle whose high tops the candles on each side of it: price took
//   resistance there. A swing low is the mirror of that: price took support there.
// - Turns at nearly the same price make one level. "Nearly" is measured by the size of a
//   typical candle, so day, week and month charts each get a width that suits them.
// - A level needs two turns or more. Above the last close it is resistance, below it
//   support, whatever it was before.

export const MIN_CANDLES = 10;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** How many candles on each side a turn must stand out from: more on a longer period. */
export const autoSwing = (candles) => Math.min(5, Math.max(2, Math.round(candles / 50)));

/** Swing highs and lows of bars[from..]. Each needs `swing` later candles to confirm it. */
export function turningPoints(bars, swing, from = 0) {
  const turns = [];
  for (let i = Math.max(from, swing); i < bars.length - swing; i++) {
    let top = true;
    let bottom = true;
    // Of two equal turns close together, the first one counts.
    for (let k = 1; k <= swing && (top || bottom); k++) {
      if (bars[i - k].high >= bars[i].high || bars[i + k].high > bars[i].high) top = false;
      if (bars[i - k].low <= bars[i].low || bars[i + k].low < bars[i].low) bottom = false;
    }
    if (top) turns.push({ i, date: bars[i].date, price: bars[i].high, kind: 'high' });
    if (bottom) turns.push({ i, date: bars[i].date, price: bars[i].low, kind: 'low' });
  }
  return turns;
}

/** Groups turns whose prices lie within `width` (a fraction) of each other, the busiest group first. */
function group(turns, width, weight) {
  let rest = [...turns].sort((a, b) => a.price - b.price);
  const groups = [];
  while (rest.length) {
    let best = null;
    for (let a = 0; a < rest.length; a++) {
      let b = a;
      let score = 0;
      while (b < rest.length && rest[b].price <= rest[a].price * (1 + width)) score += weight(rest[b++]);
      if (!best || score > best.score) best = { a, b, score };
    }
    groups.push({ turns: rest.slice(best.a, best.b), score: best.score });
    rest = [...rest.slice(0, best.a), ...rest.slice(best.b)];
  }
  return groups;
}

/**
 * The support and resistance levels of bars[from..], nearest to the last close first.
 * `swing` 0 picks the size of a turn from the length of the period.
 */
export function findLevels(bars, { from = 0, swing = 0, perSide = 3 } = {}) {
  const period = bars.slice(from);
  const used = swing || autoSwing(period.length);
  const empty = { swing: used, width: 0, resistance: [], support: [] };
  if (period.length < MIN_CANDLES) return empty;

  // A zone is a little over half a typical candle wide.
  const width = Math.min(0.08, Math.max(0.006, 0.6 * median(period.map((b) => (b.high - b.low) / b.close))));
  const close = bars.at(-1).close;
  // Later turns count for up to twice as much as early ones.
  const groups = group(turningPoints(bars, used, from), width, (t) => 1 + (t.i - from) / period.length);

  const levels = groups.map(({ turns, score }) => {
    const prices = turns.map((t) => t.price);
    const price = median(prices);
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    const touches = [...turns].sort((a, b) => a.i - b.i);
    return {
      price,
      low,
      high,
      score,
      touches,
      bounced: touches.filter((t) => t.kind === 'low').length, // took support
      rejected: touches.filter((t) => t.kind === 'high').length, // took resistance
      lastDate: touches.at(-1).date,
      side: price > close ? 'resistance' : 'support',
      testing: close >= low * (1 - width / 2) && close <= high * (1 + width / 2),
    };
  });

  const away = (level) => Math.abs(Math.log(level.price / close));
  const pick = (side) => {
    const mine = levels.filter((l) => l.side === side);
    // Busy levels first, nearer ones ahead of far ones, and never two on top of each other.
    const ranked = mine.filter((l) => l.touches.length >= 2).sort((a, b) => b.score / (1 + 6 * away(b)) - a.score / (1 + 6 * away(a)));
    const chosen = [];
    for (const level of ranked) {
      if (chosen.length < perSide && chosen.every((c) => Math.abs(Math.log(c.price / level.price)) > width)) chosen.push(level);
    }
    // Rather than nothing, the nearest single turn. It is marked as touched once.
    if (!chosen.length && mine.length) chosen.push(mine.reduce((a, b) => (away(b) < away(a) ? b : a)));
    return chosen.sort((a, b) => away(a) - away(b));
  };

  return { swing: used, width, resistance: pick('resistance'), support: pick('support') };
}
