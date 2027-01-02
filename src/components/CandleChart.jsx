import { useMemo, useState } from 'react';
import { compute, INDICATOR, keyClass, title } from '../chartIndicators.js';
import { day, fullDay, longMonth, month, monthAndYear, pct, plural, price, shares, tone } from '../format.js';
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

/** Moves the price tags apart where two levels are too close for both to be read. */
function spread(tags, gap, bottom) {
  const placed = [...tags].sort((a, b) => a.y - b.y);
  placed.forEach((t, i) => { t.at = Math.max(t.y, i ? placed[i - 1].at + gap : gap / 2); });
  for (let i = placed.length - 1; i >= 0; i--) placed[i].at = Math.min(placed[i].at, i === placed.length - 1 ? bottom - gap / 2 : placed[i + 1].at - gap);
  return placed;
}

const UNIT = { D: 'day', W: 'week', M: 'month' };

const when = (candle, timeframe) => {
  if (timeframe === 'W') return `Week of ${fullDay(candle.from)}`;
  if (timeframe === 'M') return longMonth(candle.date);
  return fullDay(candle.date);
};

/** Dates along the bottom: months on a short chart, quarters or years on a long one. */
function dateMarks(data, x, plot, timeframe) {
  const days = (Date.parse(data.at(-1).date) - Date.parse(data[0].date)) / 86400000;
  // A few weeks only, as for a new listing: too short for month names, so days are marked.
  if (days < 60 && timeframe !== 'M') {
    const marks = [];
    data.forEach((d, i) => {
      if (x(i) >= 20 && x(i) <= plot - 20 && (!marks.length || x(i) - x(marks.at(-1).i) >= 56)) marks.push({ i, text: day(d.date) });
    });
    return marks;
  }
  let period = (iso) => iso.slice(0, 7);
  let text = month;
  if (days > 1100) [period, text] = [(iso) => iso.slice(0, 4), (iso) => iso.slice(0, 4)];
  else if (days > 550) [period, text] = [(iso) => `${iso.slice(0, 4)} ${Math.floor((Number(iso.slice(5, 7)) - 1) / 3)}`, monthAndYear];
  const marks = [];
  data.forEach((d, i) => {
    const previous = marks.at(-1);
    if (i > 0 && period(d.date) !== period(data[i - 1].date) && (!previous || x(i) - x(previous.i) > 44) && x(i) < plot - 20) {
      marks.push({ i, text: text(d.date) });
    }
  });
  return marks;
}

const axisPrice = (v) => v.toLocaleString('en-IN', { minimumFractionDigits: v >= 1000 ? 0 : 2, maximumFractionDigits: v >= 1000 ? 0 : 2 });

function valueText(item, value) {
  if (value == null) return '–';
  if (item.type === 'bollinger') return `${price(value.lower)} to ${price(value.upper)}`;
  if (item.type === 'supertrend') return `${price(value.value)}, ${value.up ? 'rising' : 'falling'}`;
  if (item.type === 'rsi') return Math.round(value);
  if (item.type === 'macd') return `${value.macd.toFixed(2)}, signal ${value.signal == null ? '–' : value.signal.toFixed(2)}`;
  return price(value);
}

/** One strip under the price: volume, RSI or MACD. */
function Pane({ pane: { item, top, height, values }, data, x, body, plot, path }) {
  const heading = (
    <>
      <line className="grid" x1="0" x2={plot} y1={top - 18} y2={top - 18} />
      <text className="pane-name" x="0" y={top - 5}>{title(item)}</text>
    </>
  );

  if (item.type === 'volume') {
    const peak = Math.max(1, ...data.map((d) => d.volume));
    return (
      <g>
        {heading}
        {data.map((d, i) => (
          <rect key={d.date} className={d.close >= d.open ? 'volume up' : 'volume down'} x={x(i) - body / 2} width={body} y={top + height * (1 - d.volume / peak)} height={(height * d.volume) / peak} />
        ))}
        <text className="tick" x={plot + 8} y={top + 9}>{shares(Math.round(peak))}</text>
      </g>
    );
  }

  if (item.type === 'rsi') {
    const scale = (v) => top + height * (1 - v / 100);
    return (
      <g>
        {heading}
        {[70, 30].map((v) => (
          <g key={v}>
            <line className="guide" x1="0" x2={plot} y1={scale(v)} y2={scale(v)} />
            <text className="tick" x={plot + 8} y={scale(v) + 4}>{v}</text>
          </g>
        ))}
        <path className="line c0" d={path(values, (v) => v, scale)} />
      </g>
    );
  }

  const bound = Math.max(1e-9, ...values.flatMap((v) => (v ? [Math.abs(v.macd), Math.abs(v.signal ?? 0), Math.abs(v.hist ?? 0)] : [])));
  const scale = (v) => top + (height / 2) * (1 - v / bound);
  return (
    <g>
      {heading}
      <line className="guide" x1="0" x2={plot} y1={scale(0)} y2={scale(0)} />
      <text className="tick" x={plot + 8} y={scale(0) + 4}>0</text>
      {values.map((v, i) => v?.hist != null && (
        <rect key={data[i].date} className={v.hist >= 0 ? 'hist up' : 'hist down'} x={x(i) - body / 2} width={body} y={Math.min(scale(v.hist), scale(0))} height={Math.abs(scale(v.hist) - scale(0))} />
      ))}
      <path className="line c0" d={path(values, (v) => v.macd, scale)} />
      <path className="line c1" d={path(values, (v) => v.signal, scale)} />
    </g>
  );
}

export default function CandleChart({ candles, count, timeframe, items, levels, ceiling, pattern, hint, onOpen }) {
  const [ref, width] = useElementWidth();
  const [active, setActive] = useState(null);
  const unit = UNIT[timeframe];

  const start = Math.max(0, candles.length - count);
  const data = useMemo(() => candles.slice(start).map((b, i) => ({ ...b, prev: candles[start + i - 1]?.close })), [candles, start]);
  // Indicators are worked out on all the candles held, then cut to what is on screen.
  const series = useMemo(
    () => items.filter((item) => item.type !== 'levels' && item.type !== 'volume').map((item) => ({ item, values: compute(item, candles).slice(start) })),
    [candles, items, start],
  );
  const overlays = series.filter(({ item }) => !INDICATOR[item.type].lower);

  const compact = width < 520;
  const priceHeight = compact ? 240 : 320;
  const gutter = compact ? 54 : 66;
  const plot = Math.max(0, width - gutter);
  // Each lower indicator has its own strip, with room above it for its name.
  let bottom = priceHeight;
  const panes = items.filter((item) => INDICATOR[item.type].lower).map((item) => {
    const size = item.type === 'volume' ? [46, 60] : [58, 72];
    const pane = { item, top: bottom + 22, height: size[compact ? 0 : 1], values: series.find((s) => s.item === item)?.values };
    bottom = pane.top + pane.height;
    return pane;
  });
  const height = bottom + 20;

  const drawn = pattern ? place(pattern, candles, start) : null;
  const priceLow = Math.min(...data.map((d) => d.low), ceiling?.level ?? Infinity, ...(drawn?.prices ?? []));
  const priceHigh = Math.max(...data.map((d) => d.high), ceiling?.level ?? -Infinity, ...(drawn?.prices ?? []));
  // Stretch the scale to take in the lines, but by no more than 40% so the candles stay readable.
  const lineValues = overlays.flatMap(({ item, values }) => values.filter((v) => v != null).flatMap((v) => {
    if (item.type === 'bollinger') return [v.upper, v.lower];
    return item.type === 'supertrend' ? [v.value] : [v];
  }));
  const reach = (priceHigh - priceLow) * 0.4;
  const low = Math.max(priceLow - reach, Math.min(priceLow, ...lineValues));
  const high = Math.min(priceHigh + reach, Math.max(priceHigh, ...lineValues));
  const padding = (high - low) * 0.07 || high * 0.01;
  const min = low - padding;
  const max = high + padding;
  const y = (v) => ((max - v) / (max - min)) * priceHeight;
  const slot = plot / data.length;
  const x = (i) => slot * (i + 0.5);
  const body = Math.max(1, Math.min(11, slot * 0.66));

  /** A line through the values, broken wherever there is none. */
  const path = (values, read, scale = y) => {
    let started = false;
    return values.map((value, i) => {
      const v = value == null ? null : read(value);
      if (v == null) {
        started = false;
        return '';
      }
      const command = `${started ? 'L' : 'M'}${x(i).toFixed(1)} ${scale(v).toFixed(1)}`;
      started = true;
      return command;
    }).join('');
  };

  const found = levels ? [...levels.resistance, ...levels.support] : [];
  const tags = spread(found.map((level) => ({ level, y: y(level.price) })), 15, priceHeight);

  const index = active === null ? data.length - 1 : Math.min(active, data.length - 1);
  const shown = data[index];
  const change = shown.prev ? (shown.close / shown.prev - 1) * 100 : null;

  const point = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const i = Math.floor((event.clientX - box.left) / slot);
    setActive(Math.max(0, Math.min(data.length - 1, i)));
  };
  const keys = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpen();
      return;
    }
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!move) return;
    event.preventDefault();
    setActive(Math.max(0, Math.min(data.length - 1, index + move)));
  };

  const ceilingFrom = ceiling ? x(Math.max(0, data.findIndex((d) => d.date >= ceiling.from))) : 0;
  const ceilingText = ceiling ? `${ceiling.label} high ${price(ceiling.level)}` : '';
  const named = drawn && width > 0 ? labels(drawn, pattern, { data, x, y, plot, compact }) : null;

  return (
    <figure className="chart">
      <div className="readout" aria-live="off">
        <span className="readout-date">{when(shown, timeframe)}{shown.live ? ', live' : ''}</span>
        <span>Open <b>{price(shown.open)}</b></span>
        <span>High <b>{price(shown.high)}</b></span>
        <span>Low <b>{price(shown.low)}</b></span>
        <span>Close <b>{price(shown.close)}</b></span>
        <span className={tone(change)}>{pct(change)}</span>
        <span>Volume <b>{shares(Math.round(shown.volume))}</b></span>
      </div>
      {series.length > 0 && (
        <div className="readout values" aria-live="off">
          {series.map(({ item, values }) => (
            <span key={item.id}><i className={keyClass(item)} />{title(item)} <b>{valueText(item, values[index])}</b></span>
          ))}
        </div>
      )}

      <div ref={ref} className="chart-area">
        {width > 0 && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            tabIndex="0"
            role="img"
            aria-label={`Candles of one ${unit} each, from ${when(data[0], timeframe)} to ${when(data.at(-1), timeframe)}. Use the left and right arrow keys to read each one, and Enter to choose indicators.`}
            onPointerMove={point}
            onPointerDown={point}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
            onClick={onOpen}
            onKeyDown={keys}
          >
            <defs>
              <clipPath id="price-clip"><rect x="0" y="0" width={plot} height={priceHeight} /></clipPath>
            </defs>

            {niceTicks(min, max, compact ? 4 : 5).map((t) => (
              <g key={t}>
                <line className="grid" x1="0" x2={plot} y1={y(t)} y2={y(t)} />
                {/* No number where a level's tag sits, or where the top edge would cut it. */}
                {y(t) > 7 && !tags.some((tag) => Math.abs(tag.at - y(t)) < 11) && <text className="tick" x={plot + 8} y={y(t) + 4}>{t.toLocaleString('en-IN')}</text>}
              </g>
            ))}

            {dateMarks(data, x, plot, timeframe).map(({ i, text }) => (
              <text key={data[i].date} className="tick" x={x(i)} y={height - 5} textAnchor="middle">{text}</text>
            ))}

            {found.map((level) => (
              <rect key={`${level.side}${level.price}`} className={`level-zone ${level.side}`} x="0" width={plot} y={y(level.high) - 2} height={y(level.low) - y(level.high) + 4} />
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
                </g>
              );
            })}

            <g clipPath="url(#price-clip)">
              {overlays.map(({ item, values }) => {
                if (item.type === 'bollinger') {
                  return (
                    <g key={item.id}>
                      <path className={`line c${item.colour}`} d={path(values, (v) => v.upper)} />
                      <path className={`line c${item.colour}`} d={path(values, (v) => v.lower)} />
                      <path className={`line middle c${item.colour}`} d={path(values, (v) => v.mid)} />
                    </g>
                  );
                }
                if (item.type === 'supertrend') {
                  return (
                    <g key={item.id}>
                      <path className="line trend rising" d={path(values, (v) => (v.up ? v.value : null))} />
                      <path className="line trend falling" d={path(values, (v) => (v.up ? null : v.value))} />
                    </g>
                  );
                }
                return <path key={item.id} className={`line c${item.colour}`} d={path(values, (v) => v)} />;
              })}
            </g>

            {found.map((level) => (
              <g key={`${level.side}${level.price}`} className={`level ${level.side}`}>
                <line className={level.touches.length < 2 ? 'once' : undefined} x1="0" x2={plot} y1={y(level.price)} y2={y(level.price)} />
                {level.touches.filter((t) => t.i >= start).map((t) => (
                  <circle key={`${t.date}${t.kind}`} cx={x(t.i - start)} cy={y(t.price)} r={compact ? 2.5 : 3.5} />
                ))}
              </g>
            ))}

            {ceiling && (
              <g>
                <line className="ceiling" x1={ceilingFrom} x2={plot} y1={y(ceiling.level)} y2={y(ceiling.level)} />
                {/* A short ceiling is near the right edge, so its label moves back to stay whole. */}
                <text className="ceiling-label" x={Math.max(2, Math.min(ceilingFrom + 4, plot - ceilingText.length * LETTER - 4))} y={y(ceiling.level) - 6}>
                  {ceilingText}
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

            {tags.map(({ level, at }) => (
              <g key={`${level.side}${level.price}`} className={`level-tag ${level.side}`}>
                <rect x={plot + 2} y={at - 7} width={gutter - 3} height="14" rx="3" />
                <text x={plot + 5} y={at + 3.5}>{level.side === 'support' ? 'S' : 'R'} {axisPrice(level.price)}</text>
              </g>
            ))}

            {panes.map((pane) => <Pane key={pane.item.id} pane={pane} data={data} x={x} body={body} plot={plot} path={path} />)}

            {active !== null && <line className="crosshair" x1={x(index)} x2={x(index)} y1="0" y2={bottom} />}
          </svg>
        )}
      </div>

      <figcaption className="legend">
        {found.some((l) => l.side === 'support') && <span><i className="key support" />Support</span>}
        {found.some((l) => l.side === 'resistance') && <span><i className="key resistance" />Resistance</span>}
        {ceiling && <span><i className="key ceiling" />Ceiling</span>}
        {pattern && <span><i className="key pattern" />Pattern lines</span>}
        {series.some(({ item }) => item.type === 'macd') && <><span><i className="key c0" />MACD</span><span><i className="key c1" />Signal</span></>}
        <span><i className="key box up" />Up {unit} (hollow)</span>
        <span><i className="key box down" />Down {unit} (filled)</span>
      </figcaption>
      {hint && <p className="fine chart-hint">Click the chart to add or remove indicators.</p>}

      <details className="table-view">
        <summary>Show the last {Math.min(20, candles.length)} {plural(Math.min(20, candles.length), unit)} as a table</summary>
        <div className="scroll-x">
          <table className="plain">
            <thead>
              <tr><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume</th></tr>
            </thead>
            <tbody>
              {candles.slice(-20).reverse().map((b) => (
                <tr key={b.date}>
                  <td>{timeframe === 'D' ? day(b.date) : when(b, timeframe)}</td>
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
