import { useEffect, useRef, useState } from 'react';
import { CEILINGS } from '../../shared/breakout.js';
import { PATTERN } from '../../shared/patterns.js';
import { api } from '../api.js';
import { headline } from '../filters.js';
import { crore, fullDay, pct, price, shares, times, tone } from '../format.js';
import { useLoad } from '../hooks.js';
import CandleChart from './CandleChart.jsx';
import { fromLevel, stage } from './PatternTable.jsx';
import WatchButton from './WatchButton.jsx';

const RANGES = [[63, '3 months'], [126, '6 months'], [250, '1 year']];
const PART_MAX = { 'Ceiling broken': 35, Volume: 25, Trend: 20, 'Close near day high': 10, 'Tight base': 10 };

function Facts({ m }) {
  const facts = [
    ['Volume vs 20-day average', times(m.volRatio)],
    ['Volume', shares(m.volume)],
    ['20-day average volume', shares(Math.round(m.avgVol20))],
    ['Turnover', crore(m.turnoverCr)],
    ['RSI, 14 days', m.rsi14 == null ? '–' : Math.round(m.rsi14)],
    ['Average daily range (ATR)', m.atrPct == null ? '–' : `${m.atrPct.toFixed(1)}%`],
    ['20-day range before today', `${m.baseDepthPct.toFixed(1)}%`],
    ['50-day average', price(m.sma50)],
    ['200-day average', price(m.sma200)],
    ['52-week high', price(m.high52)],
    ['52-week low', price(m.low52)],
    ['1-month return', pct(m.ret1m, 1)],
    ['3-month return', pct(m.ret3m, 1)],
  ];
  return (
    <dl className="facts">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function PatternNote({ found }) {
  const info = PATTERN[found.id];
  return (
    <div className="pattern-note">
      <h3>{info.name}</h3>
      <p>
        <span className={found.status === 'broken' ? 'state broken' : 'state'}>{stage(found)}</span>
        {' '}Now {fromLevel(found)} ({price(found.level)}).
        {found.volRatio != null && ` Volume on that day was ${times(found.volRatio)} the usual.`}
      </p>
      <p className="fine">{info.about}</p>
      {found.points.length > 0 && found.status !== 'seen' && (
        <ol className="turns">
          {found.points.map((p) => <li key={p.date}>{p.label}: {price(p.price)} on {fullDay(p.date)}</li>)}
        </ol>
      )}
      <p className="fine">A shape in past prices, not a forecast.</p>
    </div>
  );
}

function Body({ data, demo, side, focus }) {
  const [sessions, setSessions] = useState(null); // null until a range is chosen by hand
  // undefined until something is picked here; null shows the ceiling instead.
  const [picked, setPicked] = useState(undefined);
  const m = data.metrics;
  if (!m) return <p className="notice">There isn't enough price history to analyse this stock yet.</p>;
  const c = headline(m);
  const patterns = data.patterns ?? [];
  const fallback = patterns.find((p) => p.id === focus) ?? patterns.find((p) => p.side === side);
  const shown = picked === undefined ? fallback : patterns.find((p) => p.id === picked);
  // Start far enough back to show the whole of the pattern being drawn.
  const needed = shown ? data.bars.length - data.bars.findIndex((b) => b.date >= shown.start) + 10 : 126;
  const range = sessions ?? (RANGES.find(([value]) => value >= needed)?.[0] ?? 250);

  return (
    <>
      {data.warnings.map((w) => <p key={w} className="notice problem">{w}</p>)}

      {patterns.length > 0 && (
        <div className="drawn" role="group" aria-label="Pattern drawn on the chart">
          {patterns.map((p) => (
            <button key={p.id} type="button" aria-pressed={shown?.id === p.id} onClick={() => setPicked(shown?.id === p.id ? null : p.id)}>
              {PATTERN[p.id].name}{' '}
              <span className="fine">{p.side === 'bull' ? 'Bullish' : 'Bearish'}</span>
            </button>
          ))}
        </div>
      )}
      <div className="segmented" role="group" aria-label="Chart range">
        {RANGES.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={range === value} onClick={() => setSessions(value)}>{label}</button>
        ))}
      </div>
      <CandleChart bars={data.bars} sessions={range} ceiling={shown ? null : c} pattern={shown ? { ...shown, levelName: PATTERN[shown.id].levelName } : null} />
      {shown && <PatternNote found={shown} />}
      {patterns.length === 0 && <p className="fine">No chart or candle pattern in the latest prices.</p>}

      <h3>Ceilings</h3>
      <table className="plain">
        <thead><tr><th>Window</th><th>Highest price before today</th><th>Close is</th></tr></thead>
        <tbody>
          {CEILINGS.map(({ key, label }) => {
            const level = m.ceilings[key];
            return (
              <tr key={key}>
                <td>{label}</td>
                <td>{level ? price(level.level) : 'Not enough history'}</td>
                <td className={level?.above ? 'gold' : undefined}>
                  {level ? `${Math.abs(level.pct).toFixed(1)}% ${level.above ? 'above' : 'below'}` : '–'}
                  {level?.above && level.fresh && <span className="tag">Just broke</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h3>Numbers</h3>
      <Facts m={m} />

      <h3>Score {m.score} of 100</h3>
      <ul className="score-parts">
        {m.scoreParts.map(([label, value]) => (
          <li key={label}>
            <span>{label}</span>
            <span className="track"><span style={{ width: `${Math.max(0, value / (PART_MAX[label] ?? 10)) * 100}%` }} /></span>
            <b>{Math.round(value)}</b>
          </li>
        ))}
      </ul>
      <p className="fine">The score ranks how complete a setup looks. It does not predict returns.</p>

      <h3>Splits, bonuses and dividends</h3>
      {data.adjusted.length > 0 && (
        <p className="fine">Older prices are adjusted for {data.adjusted.map((a) => `${a.purpose} (${fullDay(a.exDate)})`).join('; ')}.</p>
      )}
      {data.actions.length === 0 ? (
        <p className="fine">
          {data.actionsKnown === false ? "Couldn't load these from NSE just now." : 'NSE lists no corporate actions in the last 5 years.'}
        </p>
      ) : (
        <table className="plain">
          <thead><tr><th>Ex-date</th><th>Action</th></tr></thead>
          <tbody>
            {data.actions.map((a) => (
              <tr key={`${a.exDate}${a.purpose}`}><td>{fullDay(a.exDate)}</td><td>{a.purpose || a.type}</td></tr>
            ))}
          </tbody>
        </table>
      )}

      {!demo && (
        <p>
          <a href={`https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(data.symbol)}`} target="_blank" rel="noreferrer">
            Open {data.symbol} on nseindia.com
          </a>
        </p>
      )}
      <p className="fine">NSE data, for information and learning. Not investment advice.</p>
    </>
  );
}

export default function StockDetail({ symbol, demo, watched, onToggleWatch, onClose, side, focus }) {
  const { data, error, loading, reload } = useLoad(() => api.stock(symbol), symbol);
  const panel = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const previous = document.activeElement;
    panel.current.focus();
    const onKey = (e) => e.key === 'Escape' && close.current();
    document.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
      previous?.focus?.();
    };
  }, []);

  const m = data?.metrics;
  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`${symbol} details`} tabIndex="-1" ref={panel}>
        <header className="drawer-head">
          <div>
            <h2>{symbol}</h2>
            {m && (
              <p>
                <span className="big">{price(m.close)}</span>
                <span className={tone(m.changePct)}>{pct(m.changePct)}</span>
                <span className="fine">{fullDay(m.date)}{data.live ? ', live snapshot' : ', close'}</span>
              </p>
            )}
          </div>
          <div className="drawer-actions">
            <WatchButton on={watched} symbol={symbol} onToggle={onToggleWatch} withLabel />
            <button type="button" className="btn" onClick={onClose}>Close</button>
          </div>
        </header>
        {loading && !data && <p className="loading">Loading price history. A stock seen for the first time takes a few seconds.</p>}
        {error && <p className="notice problem">{error} <button type="button" className="text-btn" onClick={reload}>Try again</button></p>}
        {data && <Body data={data} demo={demo} side={side} focus={focus} />}
      </aside>
    </>
  );
}
