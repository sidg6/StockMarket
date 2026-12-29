import { useMemo, useState } from 'react';
import QuickTable from '../components/QuickTable.jsx';
import { applyQuick, DEFAULT_QUICK, QUICK_SORTS, QUICK_VIEWS, sortStocks } from '../filters.js';
import { clock, count, fullDay } from '../format.js';
import { useStoredState } from '../hooks.js';

const LIMITS = [['minPrice', 'Price from (₹)'], ['maxPrice', 'Price to (₹)'], ['minTurnover', 'Turnover ≥ (₹ Cr)']];

export default function QuickScan({ scan, status, onScan, watched, onToggleWatch, onOpen }) {
  const [choice, setChoice] = useStoredState('desk.quick', DEFAULT_QUICK);
  const [query, setQuery] = useState('');
  const set = (change) => setChoice((c) => ({ ...c, ...change }));

  const results = useMemo(
    () => sortStocks(applyQuick(scan?.stocks ?? [], choice, { query }), choice),
    [scan, choice, query],
  );
  const viewCounts = useMemo(
    () => QUICK_VIEWS.map(([view]) => applyQuick(scan?.stocks ?? [], { ...choice, view }).length),
    [scan, choice],
  );

  if (scan === undefined) return <p className="loading">Loading the last scan.</p>;
  const running = Boolean(status?.scan.running);
  if (!scan) {
    return (
      <div className="empty">
        <h1>{running ? 'A scan is running' : 'No quick scan yet'}</h1>
        <p>A quick scan reads today’s prices for the whole market. It takes seconds, however many stocks there are.</p>
        {!running && <button type="button" className="btn primary" onClick={onScan}>Run quick scan</button>}
      </div>
    );
  }

  const sortBy = (key) => set({ key, dir: choice.key === key ? (choice.dir === 'asc' ? 'desc' : 'asc') : key === 'symbol' ? 'asc' : 'desc' });
  const directions = choice.key === 'symbol' ? ['A to Z', 'Z to A'] : ['Low to high', 'High to low'];

  return (
    <section aria-label="Results">
      <div className="presets" role="group" aria-label="Quick screens">
        {QUICK_VIEWS.map(([view, label], i) => (
          <button
            key={view}
            type="button"
            aria-pressed={!query && choice.view === view}
            onClick={() => {
              setQuery('');
              set({ view });
            }}
          >
            {label} <span className="badge">{viewCounts[i]}</span>
          </button>
        ))}
      </div>

      <div className="toolbar">
        <input type="search" aria-label="Find a symbol" placeholder="Find a symbol" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="sort">
          <span>Sort by</span>
          <select value={choice.key} onChange={(e) => set({ key: e.target.value, dir: e.target.value === 'symbol' ? 'asc' : 'desc' })}>
            {QUICK_SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <button type="button" className="btn" onClick={() => set({ dir: choice.dir === 'asc' ? 'desc' : 'asc' })}>
          {directions[choice.dir === 'asc' ? 0 : 1]}
        </button>
      </div>

      <div className="limits">
        {LIMITS.map(([key, label]) => (
          <label key={key} className="field">
            <span>{label}</span>
            <input type="number" inputMode="decimal" min="0" placeholder="Any" value={choice[key]} onChange={(e) => set({ [key]: e.target.value })} />
          </label>
        ))}
      </div>

      <p className="summary" aria-live="polite">
        <strong>{results.length}</strong> of {scan.stocks.length} listed stocks match, picked from {count(scan.universeSize)}.
        Prices are from {fullDay(scan.date)}, read at {clock(scan.generatedAt)}.
        {query && ' Searching all of them; filters are paused.'}
      </p>
      {scan.warnings.map((w) => <p key={w} className="notice">{w}</p>)}

      {results.length > 0 ? (
        <QuickTable stocks={results} sort={choice} onSort={sortBy} watched={watched} onToggleWatch={onToggleWatch} onOpen={onOpen} />
      ) : (
        <div className="empty">
          <h2>No stocks match</h2>
          <p>Loosen a limit, or look at everything the scan listed.</p>
          <button type="button" className="btn" onClick={() => { setChoice({ ...DEFAULT_QUICK, view: 'all' }); setQuery(''); }}>Show everything</button>
        </div>
      )}
    </section>
  );
}
