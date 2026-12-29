import { useState } from 'react';
import QuickTable from '../components/QuickTable.jsx';
import StockTable from '../components/StockTable.jsx';
import SymbolSearch from '../components/SymbolSearch.jsx';
import WatchButton from '../components/WatchButton.jsx';
import { sortStocks } from '../filters.js';

export default function WatchlistTab({ scan, quick, watched, onToggleWatch, onOpen }) {
  const [sort, setSort] = useState({ key: 'score', dir: 'desc' });
  // Show whichever scan is newer. A quick one has the latest prices but no score.
  const isQuick = Boolean(quick) && (!scan || quick.generatedAt > scan.generatedAt);
  const source = isQuick ? quick : scan;
  const order = isQuick && sort.key === 'score' ? { key: 'changePct', dir: sort.dir } : sort;
  const listed = sortStocks((source?.stocks ?? []).filter((s) => watched.has(s.symbol)), order);
  const waiting = [...watched].filter((symbol) => !listed.some((s) => s.symbol === symbol)).sort();
  const sortBy = (key) => setSort({ key, dir: order.key === key && order.dir === 'desc' ? 'asc' : 'desc' });
  const Table = isQuick ? QuickTable : StockTable;

  return (
    <div className="page">
      <h1>Watchlist</h1>
      <p className="lede">Watched stocks are included in every scan, whether or not they are breaking out.</p>
      <SymbolSearch watched={watched} onPick={(symbol) => !watched.has(symbol) && onToggleWatch(symbol)} />

      {watched.size === 0 && (
        <div className="empty">
          <h2>Your watchlist is empty</h2>
          <p>Search above, or tap the star beside any stock in the scanner.</p>
        </div>
      )}
      {listed.length > 0 && (
        <Table stocks={listed} sort={order} onSort={sortBy} watched={watched} onToggleWatch={onToggleWatch} onOpen={onOpen} />
      )}
      {waiting.length > 0 && (
        <>
          <h2>{source?.partial ? 'Not analysed yet' : 'Waiting for the next scan'}</h2>
          <ul className="rows">
            {waiting.map((symbol) => (
              <li key={symbol}>
                <WatchButton on symbol={symbol} onToggle={onToggleWatch} />
                <button type="button" className="symbol-btn" onClick={() => onOpen(symbol)}>{symbol}</button>
                <span className="fine">Open it to load its chart now.</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
