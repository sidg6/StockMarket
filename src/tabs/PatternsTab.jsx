import { useMemo, useState } from 'react';
import { PATTERNS } from '../../shared/patterns.js';
import PatternTable from '../components/PatternTable.jsx';
import { applyPatterns, DEFAULT_PATTERN_FILTERS, PATTERN_SORTS, sortPatterns, PATTERN_VOLUME } from '../filters.js';
import { count as number, fullDay, plural } from '../format.js';

const COUNTS = [100, 200, 500];
const LIMITS = [['minPrice', 'Price from (₹)'], ['maxPrice', 'Price to (₹)'], ['minTurnover', 'Turnover ≥ (₹ Cr)']];
const WORDS = {
  bull: { title: 'Bullish patterns', broken: 'Broke out' },
  bear: { title: 'Bearish patterns', broken: 'Broke down' },
};

const duration = (seconds) => (seconds < 60 ? 'under a minute' : `about ${Math.round(seconds / 60)} min`);

function cost(plan) {
  if (!plan) return 'The first time takes a few minutes, as NSE gives each stock’s year in parts. Later runs are much quicker.';
  if (!plan.missing) return `Their prices are saved, so an update takes ${duration(plan.seconds)}.`;
  return `${plan.missing} of them have no saved prices yet: ${duration(plan.seconds)} to download.`;
}

export default function PatternsTab({ side, data, status, prefs, onPrefs, onScan, watched, onToggleWatch, onOpen }) {
  const [query, setQuery] = useState('');
  const known = PATTERNS.filter((p) => p.side === side);
  const stored = { ...DEFAULT_PATTERN_FILTERS, ...prefs[side] };
  const filters = { ...stored, types: stored.types.filter((id) => known.some((p) => p.id === id)) };
  const set = (change) => onPrefs((p) => ({ ...p, [side]: { ...filters, ...change } }));
  const words = WORDS[side];

  const rows = useMemo(() => (data?.rows ?? []).filter((r) => r.side === side), [data, side]);
  const results = useMemo(() => sortPatterns(applyPatterns(rows, filters, { query }), filters.sort), [rows, query, JSON.stringify(filters)]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each chip says how many it would show with the other filters as they are.
  const tally = applyPatterns(rows, { ...filters, types: [] }).reduce((by, r) => ({ ...by, [r.id]: (by[r.id] ?? 0) + 1 }), {});

  if (data === undefined) return <p className="loading">Looking for patterns.</p>;
  if (!data) return <p className="loading">Couldn’t load the patterns. Try again from another tab.</p>;

  const running = Boolean(status?.scan.running);
  const toggle = (id) => {
    setQuery('');
    set({ types: filters.types.includes(id) ? filters.types.filter((t) => t !== id) : [...filters.types, id] });
  };
  const chip = (p) => (
    <button key={p.id} type="button" aria-pressed={!query && filters.types.includes(p.id)} data-none={!tally[p.id] || undefined} onClick={() => toggle(p.id)}>
      {p.name} <span className="badge">{tally[p.id] ?? 0}</span>
    </button>
  );
  const stocks = new Set(results.map((r) => r.symbol)).size;

  return (
    <section aria-label={words.title}>
      <div className="mode-bar">
        <label className="sort look">
          <span>Stocks to check</span>
          <select value={prefs.count} onChange={(e) => onPrefs((p) => ({ ...p, count: Number(e.target.value) }))}>
            {COUNTS.map((n) => <option key={n} value={n}>{n} most traded</option>)}
          </select>
        </label>
        <button type="button" className="btn primary" onClick={onScan} disabled={running || status?.preview}>Find patterns</button>
        <p className="fine">{status?.preview ? 'This preview shows made-up stocks. Finding patterns in NSE data needs the app on your computer.' : cost(data.plan?.[prefs.count])}</p>
      </div>

      {data.checked === 0 ? (
        <div className="empty">
          <h1>{running ? 'Downloading prices' : data.stale ? 'Saved prices are out of date' : 'No price history yet'}</h1>
          <p>Patterns are read from a year of daily prices. Press Find patterns to download them; they are saved for next time.</p>
        </div>
      ) : (
        <>
          <div className="presets" role="group" aria-label="Chart patterns">
            <button type="button" aria-pressed={!query && !filters.types.length} onClick={() => { setQuery(''); set({ types: [] }); }}>All patterns</button>
            {known.filter((p) => p.group === 'chart').map(chip)}
          </div>
          <div className="presets" role="group" aria-label="Candle patterns">
            <span className="group-name">Candles</span>
            {known.filter((p) => p.group === 'candle').map(chip)}
          </div>

          <div className="pattern-filters">
            <div className="segmented" role="group" aria-label="Stage">
              {[['all', 'All'], ['broken', words.broken], ['forming', 'Forming']].map(([value, label]) => (
                <button key={value} type="button" aria-pressed={filters.status === value} onClick={() => set({ status: value })}>{label}</button>
              ))}
            </div>
            <label className="check">
              <input type="checkbox" checked={filters.volume} onChange={(e) => set({ volume: e.target.checked })} />
              <span>Volume surge ({PATTERN_VOLUME}× or more)</span>
            </label>
          </div>

          <div className="toolbar">
            <input type="search" aria-label="Find a symbol" placeholder="Find a symbol" value={query} onChange={(e) => setQuery(e.target.value)} />
            <label className="sort">
              <span>Sort by</span>
              <select value={filters.sort} onChange={(e) => set({ sort: e.target.value })}>
                {PATTERN_SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
          </div>

          <div className="limits">
            {LIMITS.map(([key, label]) => (
              <label key={key} className="field">
                <span>{label}</span>
                <input type="number" inputMode="decimal" min="0" placeholder="Any" value={filters[key]} onChange={(e) => set({ [key]: e.target.value })} />
              </label>
            ))}
          </div>

          <p className="summary" aria-live="polite">
            <strong>{results.length}</strong> {plural(results.length, 'pattern')} in {stocks} {plural(stocks, 'stock')}, out of {number(data.checked)} with
            saved prices up to {fullDay(data.tradingDate)}.
            {data.stale > 0 && ` ${data.stale} more are left out because their saved prices are old.`}
            {query && ' Searching all of them; filters are paused.'}
          </p>
          <p className="fine">These are shapes in past prices. They also turn up by chance, so check each on its chart. Not investment advice.</p>
          {data.lastRun?.warnings.map((w) => <p key={w} className="notice">{w}</p>)}

          {results.length > 0 ? (
            <PatternTable rows={results} watched={watched} onToggleWatch={onToggleWatch} onOpen={onOpen} />
          ) : (
            <div className="empty">
              <h2>No patterns match</h2>
              <p>{rows.length ? 'Choose more patterns or loosen a limit.' : `None of these stocks shows a ${side === 'bull' ? 'bullish' : 'bearish'} pattern right now.`}</p>
              {rows.length > 0 && <button type="button" className="btn" onClick={() => { set(DEFAULT_PATTERN_FILTERS); setQuery(''); }}>Reset filters</button>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
