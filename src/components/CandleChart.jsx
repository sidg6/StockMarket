import { useMemo, useState } from 'react';
import { smaSeries } from '../../shared/indicators.js';
import { day, fullDay, month, pct, price, shares, tone } from '../format.js';
import { useElementWidth } from '../hooks.js';

function niceTicks(low, high, count) {
  const raw = (high - low) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw);
  const ticks = [];
  for (let v = Math.ceil(low / step) * step; v <= high; v += step) ticks.push(Number(v.toFixed(4)));
  return ticks;
}

const LETTER = 6.8; // roughly, for keeping chart labels apart

/**
 * Text for the turning points and the key level. A label sits above a high and below a low;
 * the level's label sits on the far side of its line from the pattern and steps clear of the others.
 */
function labels(drawn, pattern, { data, x, y, plot, compact }) {
  const onScreen = (v) => Math.max(11, v); // a label at the very top must not be cut off
  // Narrow screens number the turns, to match the list under the chart.
  const marks = drawn.points.map((p, n) => {
    const text = compact && pattern.status !== 'seen' ? String(n + 1) : p.label;
    const half = (text.length * LETTER) / 2 + 2;
    const above = p.price >= (data[p.i].high + data[p.i].low) / 2;
    return { key: p.date, text, half, cx: x(p.i), cy: y(p.price), x: Math.max(half, Math.min(plot - half, x(p.i))), y: onScreen(y(p.price) + (above ? -9 : 17)) };
  });
  const levels = drawn.lines.filter((l) => l.role === 'level').map((l) => {
    const text = compact ? pattern.levelName : `${pattern.levelName} ${price(l.y2)}`;
    const width = text.length * LETTER;
    const top = onScreen(y(l.entering) + (pattern.side === 'bear' ? 16 : -7));
    const last = Math.max(2, plot - width - 2);
    const start = Math.max(2, Math.min(x(Math.max(0, l.from)) + 4, last));
    const clear = (left) => left >= 2 && left <= last
      && !marks.some((m) => Math.abs(m.y - top) < 14 && m.x + m.half > left && m.x - m.half < left + width);
    const near = [start, ...marks.flatMap((m) => [m.x + m.half + 2, m.x - m.half - width - 2])]
      .sort((a, b) => Math.abs(a - start) - Math.abs(b - start));
    return { key: l.from, text, x: near.find(clear) ?? start, y: top };
  });
  return { marks, levels };
}

/** Where a pattern's lines and turning points fall among the sessions on screen. */
function place(pattern, bars, first) {
  const index = new Map(bars.map((b, i) => [b.date, i - first]));
  const lines = pattern.lines
    .map(({ from, to, role }) => ({ from: index.get(from.date), to: index.get(to.date), y1: from.price, y2: to.price, role }))
    .filter((l) => l.from != null && l.to != null && l.to > 0)
    // entering: the line's price where it comes on screen.
    .map((l) => ({ ...l, entering: l.from >= 0 || l.to === l.from ? l.y1 : l.y1 + ((l.y2 - l.y1) * -l.from) / (l.to - l.from) }));
  const points = pattern.points
    .map((p) => ({ ...p, i: index.get(p.date) }))
    .filter((p) => p.i >= 0);
  // The prices the scale has to take in: the turns, and each line where it is on screen.
  const prices = [...points.map((p) => p.price), ...lines.flatMap((l) => [l.entering, l.y2])];
  return { lines, points, prices };
}

export default function CandleChart({ bars, sessions, ceiling, pattern }) {
  const [ref, width] = useElementWidth();
  const [active, setActive] = useState(null);

  // Averages are computed on the full history, then cut to the visible range.
  const data = useMemo(() => {
    const closes = bars.map((b) => b.close);
    const sma50 = smaSeries(closes, 50);
    const sma200 = smaSeries(closes, 200);
    const start = Math.max(0, bars.length - sessions);
    return bars.slice(start).map((b, i) => ({
      ...b,
      sma50: sma50[start + i],
      sma200: sma200[start + i],
      prev: bars[start + i - 1]?.close,
    }));
  }, [bars, sessions]);

  const compact = width < 520;
  const priceHeight = compact ? 230 : 300;
  const volumeHeight = compact ? 52 : 68;
  const gap = 12;
  const axis = 20;
  const gutter = compact ? 50 : 62;
  const plot = Math.max(0, width - gutter);
  const height = priceHeight + gap + volumeHeight + axis;

  const drawn = pattern ? place(pattern, bars, bars.length - data.length) : null;
  const priceLow = Math.min(...data.map((d) => d.low), ceiling?.level ?? Infinity, ...(drawn?.prices ?? []));
  const priceHigh = Math.max(...data.map((d) => d.high), ceiling?.level ?? -Infinity, ...(drawn?.prices ?? []));
  // Stretch the scale to take in the averages, but by no more than 40% so the candles stay readable.
  const averages = data.flatMap((d) => [d.sma50, d.sma200]).filter((v) => v != null);
  const reach = (priceHigh - priceLow) * 0.4;
  const low = Math.max(priceLow - reach, Math.min(priceLow, ...averages));
  const high = Math.min(priceHigh + reach, Math.max(priceHigh, ...averages));
  const padding = (high - low) * 0.07 || high * 0.01;
  const min = low - padding;
  const max = high + padding;
  const y = (v) => ((max - v) / (max - min)) * priceHeight;
  const slot = plot / data.length;
  const x = (i) => slot * (i + 0.5);
  const body = Math.max(1, Math.min(11, slot * 0.66));
  const volumeMax = Math.max(1, ...data.map((d) => d.volume));
  const volumeTop = (v) => priceHeight + gap + volumeHeight * (1 - v / volumeMax);

  const path = (key) => {
    let started = false;
    return data.map((d, i) => {
      if (d[key] == null) return '';
      const command = `${started ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d[key]).toFixed(1)}`;
      started = true;
      return command;
    }).join('');
  };

  const monthStarts = [];
  data.forEach((d, i) => {
    const changed = i > 0 && d.date.slice(0, 7) !== data[i - 1].date.slice(0, 7);
    const previous = monthStarts.at(-1);
    if (changed && (!previous || x(i) - x(previous) > 44) && x(i) < plot - 20) monthStarts.push(i);
  });

  const index = active === null ? data.length - 1 : Math.min(active, data.length - 1);
  const shown = data[index];
  const change = shown.prev ? (shown.close / shown.prev - 1) * 100 : null;

  const point = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const i = Math.floor((event.clientX - box.left) / slot);
    setActive(Math.max(0, Math.min(data.length - 1, i)));
  };
  const step = (event) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!move) return;
    event.preventDefault();
    setActive(Math.max(0, Math.min(data.length - 1, index + move)));
  };

  const ceilingFrom = ceiling ? x(Math.max(0, data.length - 1 - ceiling.sessions)) : 0;
  const named = drawn && width > 0 ? labels(drawn, pattern, { data, x, y, plot, compact }) : null;

  return (
    <figure className="chart">
      <div className="readout" aria-live="off">
        <span className="readout-date">{fullDay(shown.date)}{shown.live ? ', live' : ''}</span>
        <span>Open <b>{price(shown.open)}</b></span>
        <span>High <b>{price(shown.high)}</b></span>
        <span>Low <b>{price(shown.low)}</b></span>
        <span>Close <b>{price(shown.close)}</b></span>
        <span className={tone(change)}>{pct(change)}</span>
        <span>Volume <b>{shares(Math.round(shown.volume))}</b></span>
      </div>

      <div ref={ref} className="chart-area">
        {width > 0 && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            tabIndex="0"
            role="img"
            aria-label={`Daily candles from ${fullDay(data[0].date)} to ${fullDay(data.at(-1).date)}. Use left and right arrow keys to read each day.`}
            onPointerMove={point}
            onPointerDown={point}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
            onKeyDown={step}
          >
            <defs>
              <clipPath id="price-clip"><rect x="0" y="0" width={plot} height={priceHeight} /></clipPath>
            </defs>

            {niceTicks(min, max, compact ? 4 : 5).map((t) => (
              <g key={t}>
                <line className="grid" x1="0" x2={plot} y1={y(t)} y2={y(t)} />
                <text className="tick" x={plot + 8} y={y(t) + 4}>{t.toLocaleString('en-IN')}</text>
              </g>
            ))}

            {monthStarts.map((i) => (
              <text key={data[i].date} className="tick" x={x(i)} y={height - 5} textAnchor="middle">{month(data[i].date)}</text>
            ))}

            {data.map((d, i) => {
              const up = d.close >= d.open;
              const top = y(Math.max(d.open, d.close));
              const size = Math.max(1, Math.abs(y(d.open) - y(d.close)));
              return (
                <g key={d.date} className={up ? 'candle up' : 'candle down'}>
                  <line x1={x(i)} x2={x(i)} y1={y(d.high)} y2={top} />
                  <line x1={x(i)} x2={x(i)} y1={top + size} y2={y(d.low)} />
                  <rect x={x(i) - body / 2} y={top} width={body} height={size} />
                  <rect className="volume" x={x(i) - body / 2} y={volumeTop(d.volume)} width={body} height={priceHeight + gap + volumeHeight - volumeTop(d.volume)} />
                </g>
              );
            })}

            <g clipPath="url(#price-clip)">
              <path className="average sma50" d={path('sma50')} />
              <path className="average sma200" d={path('sma200')} />
            </g>

            {ceiling && (
              <g>
                <line className="ceiling" x1={ceilingFrom} x2={plot} y1={y(ceiling.level)} y2={y(ceiling.level)} />
                <text className="ceiling-label" x={ceilingFrom + 4} y={y(ceiling.level) - 6}>
                  {ceiling.label} high {price(ceiling.level)}
                </text>
              </g>
            )}

            {named && (
              <g className="pattern-drawing">
                <g clipPath="url(#price-clip)">
                  {drawn.lines.map((l) => (
                    <line key={`${l.from} ${l.role} ${l.y1}`} className={`pattern-line ${l.role}`} x1={x(l.from)} x2={x(l.to)} y1={y(l.y1)} y2={y(l.y2)} />
                  ))}
                </g>
                {named.levels.map((l) => (
                  <text key={l.key} className="pattern-label" x={l.x} y={l.y}>{l.text}</text>
                ))}
                {named.marks.map((m) => (
                  <g key={m.key}>
                    <circle className="pattern-point" cx={m.cx} cy={m.cy} r="4.5" />
                    <text className="pattern-label" x={m.x} y={m.y} textAnchor="middle">{m.text}</text>
                  </g>
                ))}
              </g>
            )}

            {active !== null && <line className="crosshair" x1={x(index)} x2={x(index)} y1="0" y2={priceHeight + gap + volumeHeight} />}
          </svg>
        )}
      </div>

      <figcaption className="legend">
        <span><i className="key sma50" />50-day average</span>
        <span><i className="key sma200" />200-day average</span>
        {ceiling && <span><i className="key ceiling" />Ceiling</span>}
        {pattern && <span><i className="key pattern" />Pattern lines</span>}
        <span><i className="key box up" />Up day (hollow)</span>
        <span><i className="key box down" />Down day (filled)</span>
      </figcaption>

      <details className="table-view">
        <summary>Show the last 20 sessions as a table</summary>
        <div className="scroll-x">
          <table className="plain">
            <thead>
              <tr><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume</th></tr>
            </thead>
            <tbody>
              {bars.slice(-20).reverse().map((b) => (
                <tr key={b.date}>
                  <td>{day(b.date)}</td>
                  <td>{price(b.open)}</td>
                  <td>{price(b.high)}</td>
                  <td>{price(b.low)}</td>
                  <td>{price(b.close)}</td>
                  <td>{shares(Math.round(b.volume))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
