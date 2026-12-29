import { crore, pct, price, shares, tone } from '../format.js';
import WatchButton from './WatchButton.jsx';

function Distance({ stock }) {
  const p = stock.from52wHighPct;
  if (p == null) return <span className="sub">Not given</span>;
  if (stock.newHigh) {
    return <span className="sub gold">{p <= -0.5 ? `New high today, now ${Math.abs(p).toFixed(1)}% below` : 'New high today'}</span>;
  }
  return <span className="sub">{Math.abs(p).toFixed(1)}% {p > 0 ? 'above' : 'below'}</span>;
}

const HEADINGS = [
  [null, 'Watch', 'c-watch'],
  ['symbol', 'Symbol', 'c-symbol'],
  ['changePct', 'Price', 'c-price'],
  ['from52wHighPct', '52-week high', 'c-ceiling'],
  ['volume', 'Volume', 'c-volume num'],
  ['turnoverCr', 'Turnover', 'c-score num'],
];

export default function QuickTable({ stocks, sort, onSort, watched, onToggleWatch, onOpen }) {
  return (
    <table className="stocks quick">
      <thead>
        <tr>
          {HEADINGS.map(([key, label, className]) => (
            <th
              key={label}
              className={className}
              aria-sort={key === sort.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
            >
              {key ? (
                <button type="button" onClick={() => onSort(key)}>
                  {label}
                  {sort.key === key && <span aria-hidden="true">{sort.dir === 'asc' ? ' ↑' : ' ↓'}</span>}
                </button>
              ) : <span className="sr-only">{label}</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {stocks.map((stock) => (
          <tr key={stock.symbol} onClick={() => onOpen(stock.symbol)}>
            <td className="c-watch">
              <WatchButton on={watched.has(stock.symbol)} symbol={stock.symbol} onToggle={onToggleWatch} />
            </td>
            <td className="c-symbol">
              <button type="button" className="symbol-btn">{stock.symbol}</button>
              {stock.series !== 'EQ' && <span className="sub">Series {stock.series}</span>}
            </td>
            <td className="c-price">
              <span className="value">{price(stock.close)}</span>
              <span className={`sub ${tone(stock.changePct)}`}>{pct(stock.changePct)}</span>
            </td>
            <td className="c-ceiling">
              <span className="value">{price(stock.high52)}<span className="unit"> 52-week high</span></span>
              <Distance stock={stock} />
            </td>
            <td className="c-volume num">
              <span className="value">{shares(stock.volume)}<span className="unit"> shares</span></span>
            </td>
            <td className="c-score num">
              <span className="value">{crore(stock.turnoverCr)}<span className="unit"> traded</span></span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
