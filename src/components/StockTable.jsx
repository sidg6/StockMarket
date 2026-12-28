import { headline } from '../filters.js';
import { crore, pct, price, times, tone } from '../format.js';
import Sparkline from './Sparkline.jsx';
import WatchButton from './WatchButton.jsx';

const sparkLabel = (stock, c) => {
  if (!c) return `${stock.symbol}: recent closing prices`;
  const where = c.above ? `${c.pct.toFixed(1)} percent above` : `${Math.abs(c.pct).toFixed(1)} percent below`;
  return `${stock.symbol}: closed ${where} the ${c.label} high of ${price(c.level)}`;
};

// The tick marks average volume, so the bar reads as "how far past normal".
function VolumeMeter({ ratio }) {
  return (
    <span className="meter" aria-hidden="true">
      <span className="meter-fill" style={{ width: `${(Math.min(ratio ?? 0, 4) / 4) * 100}%` }} />
      <span className="meter-average" />
    </span>
  );
}

function Row({ stock, watched, onToggleWatch, onOpen }) {
  const c = headline(stock);
  return (
    <tr onClick={() => onOpen(stock.symbol)}>
      <td className="c-watch">
        <WatchButton on={watched} symbol={stock.symbol} onToggle={onToggleWatch} />
      </td>
      <td className="c-symbol">
        <button type="button" className="symbol-btn">{stock.symbol}</button>
        <span className="sub">
          {stock.series !== 'EQ' && <span>Series {stock.series}</span>}
          {stock.live && <span>Intraday</span>}
          {stock.warnings?.length > 0 && <span className="caution" title={stock.warnings.join(' ')}>Check data</span>}
        </span>
      </td>
      <td className="c-price">
        <span className="value">{price(stock.close)}</span>
        <span className={`sub ${tone(stock.changePct)}`}>{pct(stock.changePct)}</span>
      </td>
      <td className="c-chart">
        <Sparkline values={stock.spark} ceiling={c} label={sparkLabel(stock, c)} />
      </td>
      <td className="c-ceiling">
        {c ? (
          <>
            <span className="value">{c.label} high</span>
            <span className={c.above ? 'sub gold' : 'sub'}>
              {c.above ? `${pct(c.pct, 1)} above` : `${Math.abs(c.pct).toFixed(1)}% below`}
              {c.above && c.fresh && <span className="tag">Just broke</span>}
            </span>
          </>
        ) : <span className="sub">Not enough history</span>}
      </td>
      <td className="c-volume">
        <span className="value">{times(stock.volRatio)}<span className="unit"> volume</span></span>
        <VolumeMeter ratio={stock.volRatio} />
      </td>
      <td className="c-turnover num wide-only">{crore(stock.turnoverCr)}</td>
      <td className="c-rsi num wide-only">{stock.rsi14 == null ? '–' : Math.round(stock.rsi14)}</td>
      <td className="c-score num">
        <span className="score">{stock.score}</span>
        <span className="unit"> score</span>
      </td>
    </tr>
  );
}

const HEADINGS = [
  [null, 'Watch', 'c-watch'],
  ['symbol', 'Symbol', 'c-symbol'],
  ['changePct', 'Price', 'c-price'],
  [null, 'Last 60 sessions', 'c-chart'],
  ['abovePct', 'Ceiling', 'c-ceiling'],
  ['volRatio', 'Volume', 'c-volume'],
  ['turnoverCr', 'Turnover', 'c-turnover num wide-only'],
  ['rsi14', 'RSI', 'c-rsi num wide-only'],
  ['score', 'Score', 'c-score num'],
];

export default function StockTable({ stocks, sort, onSort, watched, onToggleWatch, onOpen }) {
  return (
    <table className="stocks">
      <thead>
        <tr>
          {HEADINGS.map(([key, label, className]) => (
            <th
              key={label}
              className={className}
              aria-sort={sort && key === sort.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
            >
              {key && onSort ? (
                <button type="button" onClick={() => onSort(key)}>
                  {label}
                  {sort.key === key && <span aria-hidden="true">{sort.dir === 'asc' ? ' ↑' : ' ↓'}</span>}
                </button>
              ) : <span className={label === 'Watch' ? 'sr-only' : undefined}>{label}</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {stocks.map((stock) => (
          <Row
            key={stock.symbol}
            stock={stock}
            watched={watched.has(stock.symbol)}
            onToggleWatch={onToggleWatch}
            onOpen={onOpen}
          />
        ))}
      </tbody>
    </table>
  );
}
