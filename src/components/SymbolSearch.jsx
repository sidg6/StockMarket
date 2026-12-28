import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { price } from '../format.js';

export default function SymbolSearch({ watched, onPick }) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState({ results: null, error: null });

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setState({ results: null, error: null });
      return undefined;
    }
    let live = true;
    const timer = setTimeout(() => {
      api.search(q).then(
        (r) => live && setState({ results: r.results, error: null }),
        (e) => live && setState({ results: null, error: e.message }),
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);

  const pick = (symbol) => {
    onPick(symbol);
    setQuery('');
  };

  return (
    <form
      className="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (state.results?.length) pick(state.results[0].symbol);
      }}
      onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
    >
      <label className="field">
        <span>Add a stock by name or symbol</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type at least 2 letters" autoComplete="off" />
      </label>
      {state.error && <p className="notice problem">{state.error}</p>}
      {state.results && (
        <ul className="search-results">
          {state.results.length === 0 && <li className="empty-result">No symbol matches “{query.trim()}”.</li>}
          {state.results.map((r) => (
            <li key={r.symbol}>
              <button type="button" onClick={() => pick(r.symbol)}>
                <span>{r.symbol}</span>
                <span className="sub">{watched.has(r.symbol) ? 'Already watching' : price(r.close)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
