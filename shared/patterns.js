// Classic chart and candle patterns, found in daily prices.
//
// Prices are handled as logarithms, so a move of 3% is the same size anywhere on the chart, and a
// bearish pattern is exactly its bullish twin turned upside down. Each rule is therefore written
// once, for the bullish case, and run a second time on the flipped prices.
//
// A pattern is a shape in past prices. It is not a forecast.

const pc = (percent) => Math.log(1 + percent / 100);

export const MIN_BARS = 60; // chart patterns need at least this much history
const RECENT_BREAK = 15; // sessions after which a breakout is old news
const FORMING_MAX = 40; // sessions since the last turn while a shape still counts as forming

const entry = (id, side, group, name, levelName, about) => ({ id, side, group, name, levelName, about });

export const PATTERNS = [
  entry('double-bottom', 'bull', 'chart', 'Double bottom', 'Neckline',
    'Two lows at nearly the same price, at least 12 sessions apart, after a fall. It breaks out when the price closes above the high between them.'),
  entry('triple-bottom', 'bull', 'chart', 'Triple bottom', 'Neckline',
    'Three lows at nearly the same price, after a fall. It breaks out above the highest point between them.'),
  entry('inverse-head-shoulders', 'bull', 'chart', 'Inverse head and shoulders', 'Neckline',
    'Three lows after a fall, the middle one deeper than the other two. It breaks out above the line joining the two highs between them.'),
  entry('cup-handle', 'bull', 'chart', 'Cup and handle', 'Rim',
    'A long, rounded dip between two highs at a similar price, then a small dip. It breaks out above the right-hand high.'),
  entry('ascending-triangle', 'bull', 'chart', 'Ascending triangle', 'Flat top',
    'Highs stop at about the same price while lows keep rising. It breaks out above the flat top.'),
  entry('triangle-breakout', 'bull', 'chart', 'Triangle breakout', 'Upper line',
    'Highs falling and lows rising into a point. It is listed only after the price closes above the upper line.'),
  entry('falling-wedge', 'bull', 'chart', 'Falling wedge', 'Upper line',
    'Highs and lows both falling, the highs faster, so the range narrows. It breaks out above the upper line.'),
  entry('bull-flag', 'bull', 'chart', 'Bull flag', 'Flag line',
    'A sharp rise of 15% or more within about two weeks, then a short, gentle drift down that gives back less than half.'),
  entry('bullish-engulfing', 'bull', 'candle', 'Bullish engulfing', 'Pattern high',
    'After a fall, an up day whose body covers the whole body of the down day before it.'),
  entry('hammer', 'bull', 'candle', 'Hammer', 'Pattern high',
    'After a fall, a day that dropped a long way and closed back near its high: a long lower tail and a small body.'),
  entry('morning-star', 'bull', 'candle', 'Morning star', 'Pattern high',
    'After a fall: a big down day, then a small day, then an up day closing past the middle of the first.'),

  entry('double-top', 'bear', 'chart', 'Double top', 'Neckline',
    'Two highs at nearly the same price, at least 12 sessions apart, after a rise. It breaks down when the price closes below the low between them.'),
  entry('triple-top', 'bear', 'chart', 'Triple top', 'Neckline',
    'Three highs at nearly the same price, after a rise. It breaks down below the lowest point between them.'),
  entry('head-shoulders', 'bear', 'chart', 'Head and shoulders', 'Neckline',
    'Three highs after a rise, the middle one higher than the other two. It breaks down below the line joining the two lows between them.'),
  entry('inverted-cup-handle', 'bear', 'chart', 'Inverted cup and handle', 'Rim',
    'A long, rounded rise between two lows at a similar price, then a small bounce. It breaks down below the right-hand low.'),
  entry('descending-triangle', 'bear', 'chart', 'Descending triangle', 'Flat bottom',
    'Lows hold at about the same price while highs keep falling. It breaks down below the flat bottom.'),
  entry('triangle-breakdown', 'bear', 'chart', 'Triangle breakdown', 'Lower line',
    'Highs falling and lows rising into a point. It is listed only after the price closes below the lower line.'),
  entry('rising-wedge', 'bear', 'chart', 'Rising wedge', 'Lower line',
    'Highs and lows both rising, the lows faster, so the range narrows. It breaks down below the lower line.'),
  entry('bear-flag', 'bear', 'chart', 'Bear flag', 'Flag line',
    'A sharp fall of 13% or more within about two weeks, then a short, gentle drift up that wins back less than half.'),
  entry('bearish-engulfing', 'bear', 'candle', 'Bearish engulfing', 'Pattern low',
    'After a rise, a down day whose body covers the whole body of the up day before it.'),
  entry('shooting-star', 'bear', 'candle', 'Shooting star', 'Pattern low',
    'After a rise, a day that climbed a long way and closed back near its low: a long upper tail and a small body.'),
  entry('evening-star', 'bear', 'candle', 'Evening star', 'Pattern low',
    'After a rise: a big up day, then a small day, then a down day closing past the middle of the first.'),
];

export const PATTERN = Object.fromEntries(PATTERNS.map((p) => [p.id, p]));

const MIRROR = {
  'double-bottom': 'double-top',
  'triple-bottom': 'triple-top',
  'inverse-head-shoulders': 'head-shoulders',
  'cup-handle': 'inverted-cup-handle',
  'ascending-triangle': 'descending-triangle',
  'triangle-breakout': 'triangle-breakdown',
  'falling-wedge': 'rising-wedge',
  'bull-flag': 'bear-flag',
  'bullish-engulfing': 'bearish-engulfing',
  hammer: 'shooting-star',
  'morning-star': 'evening-star',
};

/** The bars as log prices. For the bearish side they are flipped, so that highs become lows. */
function view(bars, side) {
  const flip = side === 'bear' ? -1 : 1;
  const log = (v) => flip * Math.log(v);
  return {
    n: bars.length,
    o: bars.map((b) => log(b.open || b.close)),
    h: bars.map((b) => log(flip > 0 ? b.high : b.low)),
    l: bars.map((b) => log(flip > 0 ? b.low : b.high)),
    c: bars.map((b) => log(b.close)),
    v: bars.map((b) => b.volume),
    price: (y) => Math.exp(flip * y),
  };
}

function highest(s, from, to) {
  let best = -Infinity;
  for (let i = Math.max(0, from); i <= to; i++) best = Math.max(best, s.h[i]);
  return best;
}

function lowest(s, from, to) {
  let best = Infinity;
  for (let i = Math.max(0, from); i <= to; i++) best = Math.min(best, s.l[i]);
  return best;
}

/** Average daily range, counting gaps, over the sessions from `from` up to (not including) `to`. */
function typicalRange(s, from, to) {
  let sum = 0;
  let days = 0;
  for (let i = Math.max(1, from); i < to; i++) {
    sum += Math.max(s.h[i], s.c[i - 1]) - Math.min(s.l[i], s.c[i - 1]);
    days++;
  }
  return days ? sum / days : 0;
}

/** Turning points: a high or low counts once price has moved `step` back from it. They alternate. */
export function swings(s, step) {
  const turns = [];
  let looking = null; // 'H' while looking for the next high, 'L' for the next low
  let high = 0;
  let low = 0;
  for (let i = 1; i < s.n; i++) {
    if (looking !== 'L' && s.h[i] >= s.h[high]) high = i;
    if (looking !== 'H' && s.l[i] <= s.l[low]) low = i;
    if (looking !== 'L' && high < i && s.h[high] - s.l[i] >= step) {
      turns.push({ i: high, y: s.h[high], type: 'H' });
      looking = 'L';
      low = i;
      for (let k = high + 1; k < i; k++) if (s.l[k] < s.l[low]) low = k;
    } else if (looking !== 'H' && low < i && s.h[i] - s.l[low] >= step) {
      turns.push({ i: low, y: s.l[low], type: 'L' });
      looking = 'H';
      high = i;
      for (let k = low + 1; k < i; k++) if (s.h[k] > s.h[high]) high = k;
    }
  }
  // The latest extreme counts once price has come back half a step from it.
  const close = s.c[s.n - 1];
  if (looking === 'L' && close - s.l[low] >= step / 2) turns.push({ i: low, y: s.l[low], type: 'L' });
  if (looking === 'H' && s.h[high] - close >= step / 2) turns.push({ i: high, y: s.h[high], type: 'H' });
  return turns;
}

/** The straight line through two turning points. */
const through = (a, b) => (t) => a.y + ((b.y - a.y) / (b.i - a.i)) * (t - a.i);

/** Least-squares line through values[from..to]. */
function fit(values, from, to) {
  const mx = (from + to) / 2;
  let my = 0;
  for (let i = from; i <= to; i++) my += values[i];
  my /= to - from + 1;
  let top = 0;
  let bottom = 0;
  for (let i = from; i <= to; i++) {
    top += (i - mx) * (values[i] - my);
    bottom += (i - mx) ** 2;
  }
  const slope = bottom ? top / bottom : 0;
  return { slope, at: (t) => my + slope * (t - mx) };
}

/**
 * Has price closed above the level lately, or is it still on the way there?
 * Returns null if the shape has failed, gone stale or hasn't got far enough.
 */
function judge(s, from, level, floor, base = floor) {
  const last = s.n - 1;
  for (let t = from + 1; t <= last; t++) {
    if (s.c[t] > level(t)) {
      if (last - t > RECENT_BREAK || s.c[last] < level(last) - pc(3)) return null;
      return { status: 'broken', at: t };
    }
    if (s.l[t] < floor - pc(1)) return null;
  }
  if (last - from > FORMING_MAX) return null;
  return s.c[last] >= (base + level(last)) / 2 ? { status: 'forming', at: from } : null;
}

// Each finder returns { id, status, at, start, level(t), points, lines } or null.
// Points are [index, y, bullish label, bearish label]; lines are [from, y, to, y, role].

function doubleBottom(s, turns) {
  for (let k = turns.length - 1; k >= 2; k--) {
    const [a, mid, b] = [turns[k - 2], turns[k - 1], turns[k]];
    if (b.type !== 'L') continue;
    const apart = b.i - a.i;
    if (apart < 12 || apart > 150 || Math.abs(b.y - a.y) > pc(3)) continue;
    if (mid.y - Math.max(a.y, b.y) < pc(6)) continue;
    if (highest(s, a.i - 60, a.i - 5) < mid.y + pc(4)) continue; // price must have fallen into the pattern
    const level = () => mid.y;
    const state = judge(s, b.i, level, Math.min(a.y, b.y));
    if (!state) continue;
    return {
      id: 'double-bottom', ...state, start: a.i, level,
      points: [[a.i, a.y, '1st bottom', '1st top'], [b.i, b.y, '2nd bottom', '2nd top']],
      lines: [[a.i, mid.y, s.n - 1, mid.y, 'level']],
    };
  }
  return null;
}

function tripleBottom(s, turns) {
  for (let k = turns.length - 1; k >= 4; k--) {
    const [a, x, b, y, c] = turns.slice(k - 4, k + 1);
    if (c.type !== 'L') continue;
    const lows = [a.y, b.y, c.y];
    if (Math.max(...lows) - Math.min(...lows) > pc(3.5)) continue;
    if (b.i - a.i < 8 || c.i - b.i < 8 || c.i - a.i > 200) continue;
    if (Math.min(x.y, y.y) - Math.max(...lows) < pc(6)) continue;
    const neck = Math.max(x.y, y.y);
    if (highest(s, a.i - 60, a.i - 5) < neck + pc(4)) continue;
    const level = () => neck;
    const state = judge(s, c.i, level, Math.min(...lows));
    if (!state) continue;
    return {
      id: 'triple-bottom', ...state, start: a.i, level,
      points: [[a.i, a.y, '1st bottom', '1st top'], [b.i, b.y, '2nd bottom', '2nd top'], [c.i, c.y, '3rd bottom', '3rd top']],
      lines: [[a.i, neck, s.n - 1, neck, 'level']],
    };
  }
  return null;
}

function headAndShoulders(s, turns) {
  for (let k = turns.length - 1; k >= 4; k--) {
    const [left, x, head, y, right] = turns.slice(k - 4, k + 1);
    if (right.type !== 'L') continue;
    if (head.y > left.y - pc(3) || head.y > right.y - pc(3)) continue;
    if (Math.abs(right.y - left.y) > pc(6) || Math.abs(y.y - x.y) > pc(7)) continue;
    const before = head.i - left.i;
    const after = right.i - head.i;
    if (before < 5 || after < 5 || before > 3 * after || after > 3 * before || right.i - left.i > 200) continue;
    const neck = through(x, y);
    if (neck(head.i) - head.y < pc(8)) continue;
    if (neck(left.i) - left.y < pc(3) || neck(right.i) - right.y < pc(3)) continue;
    if (highest(s, left.i - 60, left.i - 5) < neck(left.i)) continue;
    const state = judge(s, right.i, neck, head.y, right.y);
    if (!state) continue;
    return {
      id: 'inverse-head-shoulders', ...state, start: left.i, level: neck,
      points: [[left.i, left.y, 'Left shoulder', 'Left shoulder'], [head.i, head.y, 'Head', 'Head'], [right.i, right.y, 'Right shoulder', 'Right shoulder']],
      lines: [[left.i, neck(left.i), s.n - 1, neck(s.n - 1), 'level']],
    };
  }
  return null;
}

function cupAndHandle(s, turns) {
  const highs = turns.filter((t) => t.type === 'H');
  for (let j = highs.length - 1; j >= 1; j--) {
    const right = highs[j];
    if (s.n - 1 - right.i < 5) continue; // no room for a handle yet
    for (let m = j - 1; m >= 0; m--) {
      const left = highs[m];
      const width = right.i - left.i;
      if (width < 35) continue;
      if (width > 220) break;
      if (Math.abs(right.y - left.y) > pc(5)) continue;
      if (highest(s, left.i + 1, right.i - 1) > Math.max(left.y, right.y) + pc(1)) continue;
      let bottom = left.i;
      for (let i = left.i + 1; i < right.i; i++) if (s.l[i] < s.l[bottom]) bottom = i;
      const depth = Math.min(left.y, right.y) - s.l[bottom];
      const place = (bottom - left.i) / width;
      if (depth < pc(12) || depth > pc(60) || place < 0.2 || place > 0.8) continue;
      // Rounded, not a V: a V spends a third of its time in the bottom third, a bowl more.
      let deep = 0;
      for (let i = left.i; i <= right.i; i++) if (s.l[i] <= s.l[bottom] + depth / 3) deep++;
      if (deep < width * 0.42) continue;
      const level = () => right.y;
      const state = judge(s, right.i + 4, level, right.y - depth / 2);
      if (!state) continue;
      const end = state.status === 'broken' ? state.at - 1 : s.n - 1;
      const handle = right.y - lowest(s, right.i + 1, end);
      if (handle < pc(2) || handle > Math.min(depth / 2, pc(15))) continue;
      if (state.status === 'forming' && s.c[s.n - 1] < right.y - pc(6)) continue;
      return {
        id: 'cup-handle', ...state, start: left.i, level,
        points: [[left.i, left.y, 'Left rim', 'Left rim'], [bottom, s.l[bottom], 'Bottom', 'Top'], [right.i, right.y, 'Right rim', 'Right rim']],
        lines: [[left.i, right.y, s.n - 1, right.y, 'level']],
      };
    }
  }
  return null;
}

/** Two converging lines that held every turn and close before session `end`. */
function squeeze(s, turns, end) {
  const recent = turns.filter((t) => t.i < end && t.i >= end - 150);
  const highs = recent.filter((t) => t.type === 'H');
  const lows = recent.filter((t) => t.type === 'L');
  for (const first of highs) {
    const up = highs.filter((t) => t.i >= first.i);
    const down = lows.filter((t) => t.i > first.i);
    if (up.length < 2 || down.length < 2 || up.length + down.length < 5) break; // later starts have fewer still
    if (end - first.i < 20) break;
    const upper = through(up[0], up.at(-1));
    const lower = through(down[0], down.at(-1));
    const mouth = upper(first.i) - lower(first.i);
    const throat = upper(end - 1) - lower(end - 1);
    if (mouth < pc(7) || throat <= 0 || throat > mouth * 0.7) continue;
    if (up.some((t) => Math.abs(t.y - upper(t.i)) > pc(1.5))) continue;
    if (down.some((t) => Math.abs(t.y - lower(t.i)) > pc(1.5))) continue;
    let held = true;
    for (let t = first.i; t < end && held; t++) held = s.c[t] <= upper(t) + pc(1) && s.c[t] >= lower(t) - pc(1.5);
    if (!held) continue;
    const top = upper(end - 1) - upper(first.i);
    const floor = lower(end - 1) - lower(first.i);
    let id = null;
    if (Math.abs(top) <= pc(2) && floor >= pc(3)) id = 'ascending-triangle';
    else if (top <= -pc(3) && floor <= -pc(3)) id = 'falling-wedge';
    else if (top <= -pc(3) && floor >= pc(3)) id = 'triangle-breakout';
    if (!id) continue;
    return {
      id, start: first.i, level: upper,
      points: [],
      lines: [[up[0].i, up[0].y, s.n - 1, upper(s.n - 1), 'level'], [down[0].i, down[0].y, s.n - 1, lower(s.n - 1), 'edge']],
      lower,
    };
  }
  return null;
}

function triangle(s, turns) {
  const last = s.n - 1;
  for (let b = Math.max(MIN_BARS / 2, last - RECENT_BREAK); b <= last; b++) {
    const shape = squeeze(s, turns, b);
    if (!shape || s.c[b] <= shape.level(b) || s.c[b - 1] > shape.level(b - 1)) continue;
    return s.c[last] >= shape.level(last) - pc(3) ? { ...shape, status: 'broken', at: b } : null;
  }
  const shape = squeeze(s, turns, s.n);
  // Until it breaks, a triangle pointing both ways says nothing about direction.
  if (!shape || shape.id === 'triangle-breakout') return null;
  const close = s.c[last];
  if (close > shape.level(last) || close < (shape.level(last) + shape.lower(last)) / 2) return null;
  return { ...shape, status: 'forming', at: last };
}

function bullFlag(s) {
  const last = s.n - 1;
  const minRise = Math.max(pc(15), 4.5 * typicalRange(s, s.n - 60, s.n));
  for (let top = last - 4; top >= Math.max(20, last - 30); top--) {
    if (highest(s, top - 10, top - 1) > s.h[top]) continue;
    let from = top - 2;
    for (let k = Math.max(0, top - 12); k < top - 1; k++) if (s.l[k] < s.l[from]) from = k;
    const rise = s.h[top] - s.l[from];
    if (rise < minRise) continue;

    let broke = null;
    let line = null;
    let failed = false;
    for (let b = top + 1; b <= last; b++) {
      if (b - top > 4) {
        const f = fit(s.h, top, b - 1);
        if (f.slope <= 0 && s.c[b] > f.at(b) && s.c[b] > Math.max(s.h[b - 1], s.h[b - 2], s.h[b - 3])) {
          broke = b;
          line = f;
          break;
        }
      }
      // A flag gives back less than half the rise and does not push on to new highs.
      if (s.l[b] < s.h[top] - rise / 2 || s.h[b] > s.h[top] + pc(1) || b - top > 20) {
        failed = true;
        break;
      }
    }
    if (failed) continue;
    if (broke !== null) {
      if (last - broke > 10 || s.c[last] < line.at(broke) - pc(3)) continue;
    } else {
      line = fit(s.h, top, last);
      if (line.slope > 0) continue;
    }
    // The flag is over once it breaks, so the level stays where it was broken.
    const level = (t) => line.at(Math.min(t, broke ?? t));
    return {
      id: 'bull-flag', status: broke === null ? 'forming' : 'broken', at: broke ?? last, start: from, level,
      points: [[from, s.l[from], 'Pole starts', 'Pole starts'], [top, s.h[top], 'Pole top', 'Pole bottom']],
      lines: [[from, s.l[from], top, s.h[top], 'edge'], [top, line.at(top), broke ?? last, line.at(broke ?? last), 'level']],
    };
  }
  return null;
}

/** Candle patterns completed in the last two sessions. */
function candles(s) {
  const found = new Map();
  const body = (i) => s.c[i] - s.o[i];
  const had = (i) => s.c[i - 1] <= s.c[i - 8] - pc(4); // price had been falling before session i
  const add = (id, at, length, label, mirrorLabel) => {
    if (found.has(id)) return;
    const start = at - length + 1;
    const high = highest(s, start, at);
    let lowAt = start;
    for (let k = start + 1; k <= at; k++) if (s.l[k] < s.l[lowAt]) lowAt = k;
    found.set(id, {
      id, status: 'seen', at, start, level: () => high,
      points: [[lowAt, s.l[lowAt], label, mirrorLabel]],
      lines: [[start, high, s.n - 1, high, 'level']],
    });
  };

  for (const i of [s.n - 1, s.n - 2]) {
    if (i < 15) break;
    const range = typicalRange(s, i - 14, i);

    if (body(i - 1) < -0.25 * range && body(i) > -1.1 * body(i - 1)
      && s.o[i] <= s.c[i - 1] + pc(0.1) && s.c[i] >= s.o[i - 1] && had(i)) {
      add('bullish-engulfing', i, 2, 'Engulfing', 'Engulfing');
    }

    const size = Math.abs(body(i));
    const tail = Math.min(s.o[i], s.c[i]) - s.l[i];
    const wick = s.h[i] - Math.max(s.o[i], s.c[i]);
    const span = s.h[i] - s.l[i];
    if (tail >= 2 * size && wick <= 0.15 * span && span >= 0.8 * range && s.l[i] <= lowest(s, i - 7, i - 1) && had(i)) {
      add('hammer', i, 1, 'Hammer', 'Shooting star');
    }

    const first = -body(i - 2);
    if (first >= 0.8 * range && Math.abs(body(i - 1)) <= 0.4 * first
      && Math.max(s.o[i - 1], s.c[i - 1]) <= s.c[i - 2] + 0.25 * first
      && body(i) > 0 && s.c[i] >= s.c[i - 2] + first / 2 && had(i - 2)) {
      add('morning-star', i, 3, 'Morning star', 'Evening star');
    }
  }
  return [...found.values()];
}

const better = (a, b) => !b || (a.status === b.status ? a.at > b.at : a.status === 'broken');

function findOneSide(s) {
  const best = new Map();
  const keep = (match) => {
    if (match && better(match, best.get(match.id))) best.set(match.id, match);
  };

  if (s.n >= MIN_BARS) {
    // A turn has to be a fair size for this stock: a few days' typical range.
    const step = Math.min(pc(12), Math.max(pc(4), 2.5 * typicalRange(s, s.n - 60, s.n)));
    for (const turns of [swings(s, step), swings(s, step * 1.6)]) {
      for (const find of [headAndShoulders, tripleBottom, doubleBottom, cupAndHandle]) keep(find(s, turns));
    }
    keep(triangle(s, swings(s, Math.max(pc(3), step * 0.6))));
    keep(bullFlag(s));

    // Keep the fuller reading when the same turns make two shapes.
    const hs = best.get('inverse-head-shoulders');
    if (hs) {
      best.delete('triple-bottom');
      const tri = best.get('ascending-triangle');
      if (tri && Math.abs(tri.level(s.n - 1) - hs.level(s.n - 1)) < pc(3)) best.delete('ascending-triangle');
    }
    const triple = best.get('triple-bottom');
    if (triple && best.get('double-bottom')?.points.at(-1)[0] === triple.points.at(-1)[0]) best.delete('double-bottom');
  }
  return [...best.values(), ...candles(s)];
}

/**
 * Every pattern in the latest prices, newest first. `bars` are daily, oldest first,
 * already adjusted for splits and bonuses.
 */
export function findPatterns(bars) {
  if (bars.length < 21) return [];
  const last = bars.length - 1;
  const out = [];
  for (const side of ['bull', 'bear']) {
    const s = view(bars, side);
    for (const match of findOneSide(s)) {
      const id = side === 'bull' ? match.id : MIRROR[match.id];
      const level = s.price(match.level(last));
      const before = bars.slice(Math.max(0, match.at - 20), match.at);
      const usual = before.reduce((sum, b) => sum + b.volume, 0) / (before.length || 1);
      out.push({
        id,
        side,
        status: match.status,
        date: bars[match.at].date,
        age: last - match.at,
        start: bars[match.start].date,
        level,
        distancePct: (bars[last].close / level - 1) * 100,
        volRatio: match.status !== 'forming' && usual ? bars[match.at].volume / usual : null,
        points: match.points.map(([i, y, up, down]) => ({ date: bars[i].date, price: s.price(y), label: side === 'bull' ? up : down })),
        lines: match.lines.map(([from, y1, to, y2, role]) => ({
          from: { date: bars[from].date, price: s.price(y1) },
          to: { date: bars[to].date, price: s.price(y2) },
          role,
        })),
      });
    }
  }
  return out.sort((a, b) => a.age - b.age || a.id.localeCompare(b.id));
}
