import { useEffect, useMemo, useRef, useState } from 'react';
import { CEILINGS, MIN_SESSIONS } from '../../shared/breakout.js';
import { findLevels, MIN_CANDLES } from '../../shared/levels.js';
import { PATTERN } from '../../shared/patterns.js';
import { TIMEFRAMES, toTimeframe } from '../../shared/timeframes.js';
import { api } from '../api.js';
import { candlesNeeded, cleanItems, DEFAULT_ITEMS } from '../chartIndicators.js';
import { headline } from '../filters.js';
import { crore, fullDay, pct, plural, price, shares, times, tone } from '../format.js';
import { useLoad, useStoredState } from '../hooks.js';
import CandleChart from './CandleChart.jsx';
import IndicatorPanel from './IndicatorPanel.jsx';
import LevelList from './LevelList.jsx';
import { fromLevel, stage } from './PatternTable.jsx';
import WatchButton from './WatchButton.jsx';

// Periods to look at, as a number of candles, for each candle size.
const RANGES = {
  D: [[63, '3 months'], [126, '6 months'], [250, '1 year']],
  W: [[52, '1 year'], [104, '2 years'], [260, '5 years']],
  M: [[24, '2 years'], [60, '5 years']],
};
const LONG_RANGE = { W: 104, M: 60 }; // what a week or month chart opens on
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

const lent = (lakh) => (lakh < 100 ? `₹${lakh.toFixed(1)} lakh` : crore(lakh / 100));
const percentOfAll = (v) => (v > 0 && v < 0.01 ? 'Under 0.01%' : `${v.toFixed(2)}%`);
const STALE_DAYS = 5; // NSE publishes a day later, and holidays can add to that

/** How many of the company's shares were bought with money lent by brokers (margin trading). */
function MarginFunding({ margin, priceDate }) {
  const dataTab = <a href="#/data">Data tab</a>;
  if (!margin) {
    return <p className="fine">No figure yet. NSE publishes it in a daily file, which you add on the {dataTab}.</p>;
  }
  const { date, listed, qty, amountLakh, pct: funded, shares: issued, sharesDate } = margin;
  const old = Date.parse(priceDate) - Date.parse(date) > STALE_DAYS * 86400000;
  return (
    <div className="funding">
      {!listed ? (
        <p><b>0%</b> NSE's report lists no margin funding for this share.</p>
      ) : funded == null ? (
        <>
          <p><b>{shares(qty)}</b> shares are margin funded.</p>
          <p>To see this as a percent of all shares, add NSE's PR.zip on the {dataTab}.</p>
        </>
      ) : (
        <>
          <p><b>{percentOfAll(funded)}</b> of all shares are margin funded.</p>
          <p>
            That is {shares(qty)} of {shares(issued)} shares.
            {amountLakh != null && ` Brokers have lent ${lent(amountLakh)} on them.`}
          </p>
        </>
      )}
      <p className="fine">
        NSE's report for {fullDay(date)}. It counts NSE only, not BSE.
        {sharesDate && sharesDate !== date && ` Number of shares as on ${fullDay(sharesDate)}.`}
      </p>
      {old && <p className="fine">This report is older than the prices above. Add a newer one on the {dataTab}.</p>}
    </div>
  );
}

/** Ceilings, numbers and score. They need at least MIN_SESSIONS days of prices. */
function Figures({ m }) {
  return (
    <>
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
    </>
  );
}

/** Older daily prices in front of the ones the stock page already has. */
const withOlder = (older, bars) => (older?.length ? [...older.filter((b) => b.date < bars[0].date), ...bars] : bars);

/**
 * Older daily prices, fetched a few pages at a time until there are `target` days in all
 * or NSE has no more. A target of 0 asks for nothing.
 */
function useOlder(symbol, target) {
  const [state, setState] = useState({ data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const enough = !target || Boolean(state.data?.complete) || (state.data?.bars.length ?? 0) >= target;
  useEffect(() => {
    if (enough) return undefined;
    let live = true;
    const load = async () => {
      setState((s) => ({ ...s, error: null }));
      // Five years takes a handful of calls. The limit keeps a fault from asking for ever.
      for (let call = 0; call < 12 && live; call++) {
        const data = await api.older(symbol);
        if (live) setState({ data, error: null });
        if (data.complete || data.bars.length >= target) return;
      }
      if (live) setState((s) => ({ ...s, error: 'Not all the older prices are in yet.' }));
    };
    load().catch((err) => live && setState((s) => ({ ...s, error: err.message })));
    return () => {
      live = false;
    };
  }, [symbol, target, enough, attempt]);
  return { ...state, loading: !enough && !state.error, retry: () => setAttempt((n) => n + 1) };
}

function Body({ data, demo, side, focus, panel, setPanel }) {
  // The candle size and the indicators are kept for the next stock and the next visit.
  const [prefs, setPrefs] = useStoredState('breakout-chart', { timeframe: 'D', items: DEFAULT_ITEMS });
  const timeframe = TIMEFRAMES.some((t) => t.key === prefs.timeframe) ? prefs.timeframe : 'D';
  const items = useMemo(() => cleanItems(prefs.items), [prefs.items]);
  const setTimeframe = (key) => setPrefs((p) => ({ ...p, timeframe: key }));
  const [chosen, setChosen] = useState({}); // periods picked by hand, for each candle size
  // undefined until something is picked here; null shows the ceiling instead.
  const [picked, setPicked] = useState(undefined);
  const layout = useRef(null);

  const long = timeframe !== 'D';
  const patterns = data.patterns ?? [];
  const fallback = patterns.find((p) => p.id === focus) ?? patterns.find((p) => p.side === side);
  const shown = picked === undefined ? fallback : patterns.find((p) => p.id === picked);
  const drawable = long ? null : shown; // patterns are found on day candles, so only they can draw them
  // Start far enough back to show the whole of the pattern being drawn.
  const needed = drawable ? data.bars.length - data.bars.findIndex((b) => b.date >= drawable.start) + 10 : 126;
  const range = chosen[timeframe] ?? (long ? LONG_RANGE[timeframe] : (RANGES.D.find(([value]) => value >= needed)?.[0] ?? 250));

  // Week and month charts use the whole history. A day chart needs older prices only when
  // an average is too long to be drawn right across it from the stored year.
  const days = long ? Infinity : range - 1 + Math.max(0, ...items.map(candlesNeeded));
  const older = useOlder(data.symbol, data.bars.length && days > data.bars.length ? days : 0);
  const daily = useMemo(() => withOlder(older.data?.bars, data.bars), [older.data, data.bars]);
  const candles = useMemo(() => toTimeframe(daily, timeframe), [daily, timeframe]);
  const count = Math.min(range, candles.length);

  // Support and resistance come from the candles on screen: their size and the period.
  const settings = items.find((i) => i.type === 'levels')?.params;
  const levels = useMemo(() => (settings ? findLevels(candles, { from: candles.length - count, ...settings }) : null), [candles, count, settings]);

  useEffect(() => {
    // On a phone the indicator list covers the lower half, so the chart moves to the top.
    if (panel && window.matchMedia('(max-width: 760px)').matches) layout.current?.scrollIntoView({ block: 'start' });
  }, [panel]);

  if (!data.bars.length) return <p className="notice">NSE has no daily prices for this stock yet.</p>;
  // Missing for a newly listed stock: its chart is drawn, but the figures need more days.
  const m = data.metrics;
  const c = m && headline(m);
  // The ceiling is a level of day prices ("20-day high"), so only the day chart shows it.
  const ceiling = long || drawable || !c ? null : { ...c, from: data.bars.at(-1 - c.sessions)?.date ?? data.bars[0].date };
  const { unit } = TIMEFRAMES.find((t) => t.key === timeframe);
  const warnings = [...new Set([...data.warnings, ...(long ? (older.data?.warnings ?? []) : [])])];

  const pick = (id) => {
    if (long) {
      setTimeframe('D');
      setPicked(id);
    } else setPicked(shown?.id === id ? null : id);
  };

  return (
    <>
      {warnings.map((w) => <p key={w} className="notice problem">{w}</p>)}
      {!m && (
        <p className="notice">
          Only {data.bars.length} {plural(data.bars.length, 'day')} of prices so far, from {fullDay(data.bars[0].date)}. The
          score, ceilings and patterns need {MIN_SESSIONS} days.
        </p>
      )}

      {patterns.length > 0 && (
        <div className="drawn" role="group" aria-label="Pattern drawn on the chart">
          {patterns.map((p) => (
            <button key={p.id} type="button" aria-pressed={drawable?.id === p.id} onClick={() => pick(p.id)}>
              {PATTERN[p.id].name}{' '}
              <span className="fine">{p.side === 'bull' ? 'Bullish' : 'Bearish'}</span>
            </button>
          ))}
        </div>
      )}
      <div className="chart-tools">
        <div className="segmented" role="group" aria-label="Candle size">
          {TIMEFRAMES.map(({ key, label }) => (
            <button key={key} type="button" aria-pressed={timeframe === key} onClick={() => setTimeframe(key)}>{label}</button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label="Chart range">
          {RANGES[timeframe].map(([value, label]) => (
            <button key={value} type="button" aria-pressed={range === value} onClick={() => setChosen({ ...chosen, [timeframe]: value })}>{label}</button>
          ))}
        </div>
        <button type="button" className="btn" aria-expanded={panel} onClick={() => setPanel(!panel)}>Indicators</button>
      </div>
      {long && older.loading && <p className="fine" role="status">Getting older prices from NSE. The chart goes back to {fullDay(daily[0].date)} so far.</p>}
      {long && older.error && <p className="notice problem">{older.error} <button type="button" className="text-btn" onClick={older.retry}>Try again</button></p>}
      {long && older.data?.complete && candles.length < range && <p className="fine">NSE has prices for this stock from {fullDay(daily[0].date)}.</p>}

      <div className={panel ? 'chart-layout open' : 'chart-layout'} ref={layout}>
        <div className="chart-column">
          <CandleChart
            candles={candles}
            count={count}
            timeframe={timeframe}
            items={items}
            levels={levels}
            ceiling={ceiling}
            pattern={drawable ? { ...drawable, levelName: PATTERN[drawable.id].levelName } : null}
            hint={!panel}
            onOpen={() => setPanel(true)}
          />
          {levels && (count < MIN_CANDLES
            ? <p className="fine">Support and resistance lines need at least {MIN_CANDLES} candles. There {count === 1 ? 'is' : 'are'} {count}.</p>
            : <LevelList levels={levels} close={candles.at(-1).close} count={count} unit={unit} />)}
        </div>
        {panel && (
          <IndicatorPanel items={items} onChange={(next) => setPrefs((p) => ({ ...p, items: next }))} onClose={() => setPanel(false)} candles={candles.length} unit={unit} />
        )}
      </div>
      {drawable && <PatternNote found={drawable} />}
      {long && patterns.length > 0 && <p className="fine">Patterns are found on day candles. Choose Day, or a pattern above, to see its lines.</p>}
      {m && patterns.length === 0 && <p className="fine">No chart or candle pattern in the latest prices.</p>}

      <h3>Margin funding</h3>
      <MarginFunding margin={data.margin} priceDate={data.bars.at(-1).date} />

      {m && <Figures m={m} />}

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
  const [panel, setPanel] = useState(false); // the indicator list
  const panelOpen = useRef(panel);
  panelOpen.current = panel;
  const drawer = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const previous = document.activeElement;
    drawer.current.focus();
    // Escape closes the indicator list first, then the stock.
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (panelOpen.current) setPanel(false);
      else close.current();
    };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
      previous?.focus?.();
    };
  }, []);

  // The latest price comes from the candles, so that a newly listed stock shows one too.
  const [before, last] = [data?.bars.at(-2), data?.bars.at(-1)];
  const change = before && last ? (last.close / before.close - 1) * 100 : null;
  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <aside className={panel ? 'drawer wide' : 'drawer'} role="dialog" aria-modal="true" aria-label={`${symbol} details`} tabIndex="-1" ref={drawer}>
        <header className="drawer-head">
          <div>
            <h2>{symbol}</h2>
            {last && (
              <p>
                <span className="big">{price(last.close)}</span>
                {change != null && <span className={tone(change)}>{pct(change)}</span>}
                <span className="fine">{fullDay(last.date)}{data.live ? ', live snapshot' : ', close'}</span>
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
        {data && <Body key={data.symbol} data={data} demo={demo} side={side} focus={focus} panel={panel} setPanel={setPanel} />}
      </aside>
    </>
  );
}
