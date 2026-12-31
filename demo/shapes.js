// Made-up price paths with a known pattern in each, for the sample data and the tests.

// Each shape is a starting price, then [sessions, price reached] legs.
// `candles` are extra last days, each [open, high, low, close] as a multiple of the previous close.
const BULLISH = {
  'double-bottom': { legs: [150, [45, 100], [14, 115], [14, 101], [13, 119]] },
  'triple-bottom': { legs: [145, [35, 100], [11, 114], [11, 100.5], [11, 113.5], [11, 101], [7, 111]] },
  'inverse-head-shoulders': { legs: [158, [35, 110], [10, 124], [12, 99], [12, 124.5], [10, 111], [11, 130]] },
  'cup-handle': { legs: [90, [60, 150], [20, 128], [15, 117], [20, 115], [15, 118], [20, 132], [18, 150], [8, 141], [6, 154]] },
  'ascending-triangle': { legs: [100, [40, 130], [10, 116], [10, 130], [9, 121], [9, 129.8], [7, 125], [6, 135]] },
  'triangle-breakout': { legs: [100, [40, 140], [10, 112], [10, 134], [10, 117], [10, 129], [8, 121], [7, 136]] },
  'falling-wedge': { legs: [120, [40, 150], [10, 128], [10, 140], [10, 122], [10, 130], [8, 117.5], [9, 130]] },
  'bull-flag': { legs: [100, [40, 101], [10, 126], [9, 119], [3, 129]] },
  'bullish-engulfing': { legs: [150, [20, 149], [14, 132]], candles: [[0.998, 0.999, 0.982, 0.984], [0.996, 1.03, 0.994, 1.028]] },
  hammer: { legs: [150, [20, 149], [14, 132]], candles: [[1, 1.002, 0.955, 1.001]] },
  'morning-star': { legs: [150, [20, 149], [14, 132]], candles: [[1, 1.001, 0.969, 0.97], [0.998, 1.003, 0.993, 0.999], [1.002, 1.029, 1.001, 1.027]] },
};

const BEARISH_TWIN = {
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

// Turning a shape upside down (price -> 15000 / price) gives its bearish twin.
const flip = ({ legs: [start, ...legs], candles = [] }) => ({
  legs: [15000 / start, ...legs.map(([sessions, price]) => [sessions, 15000 / price])],
  candles: candles.map(([o, h, l, c]) => [1 / o, 1 / l, 1 / h, 1 / c]),
});

export const SHAPES = {
  ...BULLISH,
  ...Object.fromEntries(Object.entries(BULLISH).map(([id, shape]) => [BEARISH_TWIN[id], flip(shape)])),
};

function random(seed) {
  let a = seed * 2654435761;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (v) => Math.round(v * 20) / 20;

/** Daily bars on `dates` that end with the shape. Quiet sessions fill the time before it. */
export function shapeBars(shape, dates, { seed = 1, wobble = 0.003, volume = 1000000 } = {}) {
  const { legs: [start, ...legs], candles = [] } = shape;
  const rand = random(seed + 101);
  const noise = (size) => (rand() - 0.5) * 2 * size;

  const path = [start];
  for (const [sessions, target] of legs) {
    const from = path.at(-1);
    for (let k = 1; k <= sessions; k++) path.push(from + ((target - from) * k) / sessions);
  }
  const quiet = Array.from({ length: dates.length - path.length - candles.length }, () => start);
  const closes = [...quiet, ...path].map((v) => v * (1 + noise(wobble)));

  const bars = closes.map((close, i) => {
    const open = i ? closes[i - 1] : close;
    return { open, high: Math.max(open, close) * (1 + rand() * 0.004), low: Math.min(open, close) * (1 - rand() * 0.004), close };
  });
  for (const [open, high, low, close] of candles) {
    const last = bars.at(-1).close;
    bars.push({ open: last * open, high: last * high, low: last * low, close: last * close });
  }

  return bars.map((b, i) => ({
    date: dates[i],
    open: round(b.open),
    high: round(b.high),
    low: round(b.low),
    close: round(b.close),
    // Heavier trading on the last few days, where the breakout is.
    volume: Math.round(volume * (0.8 + rand() * 0.4) * (i >= bars.length - 4 ? 2.2 : 1)),
  }));
}
