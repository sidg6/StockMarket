import { useState } from 'react';
import StockTable from '../components/StockTable.jsx';
import SymbolSearch from '../components/SymbolSearch.jsx';
import WatchButton from '../components/WatchButton.jsx';
import { sortStocks } from '../filters.js';

export default function WatchlistTab({ scan, watched, onToggleWatch, onOpen }) {
  const [sort, setSort] = useState({ key: 'score', dir: 'desc' });
  const scanned = sortStocks((scan?.stocks ?? []).filter((s) => watched.has(s.symbol)), sort);
  const waiting = [...watched].filter((symbol) => !scanned.some((s) => s.symbol === symbol)).sort();
  const sortBy = (key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }));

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
      {scanned.length > 0 && (
        <StockTable stocks={scanned} sort={sort} onSort={sortBy} watched={watched} onToggleWatch={onToggleWatch} onOpen={onOpen} />
      )}
      {waiting.length > 0 && (
        <>
          <h2>Waiting for the next scan</h2>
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
