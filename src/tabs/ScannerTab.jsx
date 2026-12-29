import { useMemo, useState } from 'react';
import StockTable from '../components/StockTable.jsx';
import FilterPanel from '../components/FilterPanel.jsx';
import { activeCount, applyFilters, DEFAULT_FILTERS, presetFilters, PRESETS, sameFilters, SORTS, sortStocks } from '../filters.js';
import { count, fullDay, plural } from '../format.js';
import { useStoredState } from '../hooks.js';
import QuickScan from './QuickScan.jsx';

const ABOUT = {
  quick: 'Today’s prices only, ready in seconds. Open a stock to load its year and see its volume surge, 20 and 50-day ceilings and score.',
  full: 'A year of prices for the likeliest stocks, with volume surge, 20 and 50-day breakouts and scores.',
};

export default function ScannerTab({ view, onView, scan, quick, ...rest }) {
  return (
    <>
      <div className="mode-bar">
        <div className="segmented" role="group" aria-label="Kind of scan">
          <button type="button" aria-pressed={view === 'quick'} onClick={() => onView('quick')}>Quick scan</button>
          <button type="button" aria-pressed={view === 'full'} onClick={() => onView('full')}>Full scan</button>
        </div>
        <p className="fine">{ABOUT[view]}</p>
      </div>
      {view === 'quick' ? <QuickScan scan={quick} {...rest} /> : <FullScan scan={scan} {...rest} />}
    </>
  );
}

function FullScan({ scan, status, onScan, watched, onToggleWatch, onOpen }) {
  const [filters, setFilters] = useStoredState('desk.filters', DEFAULT_FILTERS);
  const [sort, setSort] = useStoredState('desk.sort', { key: 'score', dir: 'desc' });
  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState(false);

  const results = useMemo(
    () => sortStocks(applyFilters(scan?.stocks ?? [], filters, { query, watched }), sort),
    [scan, filters, query, watched, sort],
  );
  const presetCounts = useMemo(
    () => PRESETS.map((p) => applyFilters(scan?.stocks ?? [], presetFilters(p), { watched }).length),
    [scan, watched],
  );

  if (scan === undefined) return <p className="loading">Loading the last scan.</p>;
  const running = Boolean(status?.scan.running);
  if (!scan) {
    return (
      <div className="empty">
        <h1>{running ? 'A scan is running' : 'No full scan yet'}</h1>
        <p>A full scan reads the whole NSE equity list, then price history for the likeliest candidates. Stocks appear here as they are analysed. The first one takes several minutes; later ones only fetch new days.</p>
        {!running && <button type="button" className="btn primary" onClick={onScan}>Run full scan</button>}
      </div>
    );
  }

  const sortBy = (key) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 'asc' ? 'desc' : 'asc') : key === 'symbol' ? 'asc' : 'desc' }));
  const directions = sort.key === 'symbol' ? ['A to Z', 'Z to A'] : ['Low to high', 'High to low'];
  const active = activeCount(filters);

  return (
    <div className="scanner">
      <aside className={sheet ? 'filter-panel open' : 'filter-panel'} aria-label="Filters">
        <div className="sheet-head">
          <h2>Filters</h2>
          <button type="button" className="btn primary" onClick={() => setSheet(false)}>Show {results.length} {plural(results.length, 'stock')}</button>
        </div>
        <FilterPanel filters={filters} onChange={setFilters} />
      </aside>
      {sheet && <div className="backdrop sheet-backdrop" onClick={() => setSheet(false)} />}

      <section className="results" aria-label="Results">
        <div className="presets" role="group" aria-label="Quick screens">
          {PRESETS.map((preset, i) => (
            <button
              key={preset.name}
              type="button"
              aria-pressed={!query && sameFilters(filters, presetFilters(preset))}
              onClick={() => {
                setQuery('');
                setFilters(presetFilters(preset));
              }}
            >
              {preset.name} <span className="badge">{presetCounts[i]}</span>
            </button>
          ))}
        </div>

        <div className="toolbar">
          <input type="search" aria-label="Find a symbol" placeholder="Find a symbol" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="button" className="btn filters-toggle" onClick={() => setSheet(true)}>
            Filters{active > 0 && <span className="badge">{active}</span>}
          </button>
          <label className="sort">
            <span>Sort by</span>
            <select value={sort.key} onChange={(e) => setSort({ key: e.target.value, dir: e.target.value === 'symbol' ? 'asc' : 'desc' })}>
              {SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <button type="button" className="btn" onClick={() => setSort((s) => ({ ...s, dir: s.dir === 'asc' ? 'desc' : 'asc' }))}>
            {directions[sort.dir === 'asc' ? 0 : 1]}
          </button>
        </div>

        {scan.partial && (
          <p className="notice">
            {running ? 'Still scanning. The list is filling up, likeliest stocks first.' : 'The scan did not finish, so this list is incomplete.'}
          </p>
        )}
        <p className="summary" aria-live="polite">
          <strong>{results.length}</strong> of {scan.stocks.length} analysed stocks match. Prices are from {fullDay(scan.date)},{' '}
          {scan.intraday ? 'during market hours' : 'end of day'}. The scan looked through {count(scan.universeSize)} stocks first.
          {query && ' Searching all of them; filters are paused.'}
        </p>
        {scan.intraday && <p className="notice">This scan ran while the market was open, so volume covers only part of the day.</p>}
        {scan.warnings.map((w) => <p key={w} className="notice">{w}</p>)}
        {scan.failed > 0 && <p className="notice">{scan.failed} {plural(scan.failed, 'stock')} couldn't be analysed, for example {scan.errors[0].symbol}: {scan.errors[0].message}</p>}

        {results.length > 0 ? (
          <StockTable stocks={results} sort={sort} onSort={sortBy} watched={watched} onToggleWatch={onToggleWatch} onOpen={onOpen} />
        ) : (
          <div className="empty">
            <h2>No stocks match</h2>
            <p>Loosen a filter, or try the “About to break” screen to see stocks just under their ceiling.</p>
            <button type="button" className="btn" onClick={() => { setFilters(DEFAULT_FILTERS); setQuery(''); }}>Reset filters</button>
          </div>
        )}
      </section>
    </div>
  );
}
