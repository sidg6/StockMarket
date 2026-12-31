import { PATTERN } from '../../shared/patterns.js';
import { day, pct, price, times, tone } from '../format.js';
import Sparkline from './Sparkline.jsx';
import WatchButton from './WatchButton.jsx';

/** "Broke out 23 Dec", "Forming" or "Candle on 28 Dec". */
export function stage(found) {
  if (found.status === 'forming') return 'Forming';
  if (found.status === 'seen') return `Candle on ${day(found.date)}`;
  return `${found.side === 'bull' ? 'Broke out' : 'Broke down'} ${day(found.date)}`;
}

export const fromLevel = (found) =>
  `${Math.abs(found.distancePct).toFixed(1)}% ${found.distancePct >= 0 ? 'above' : 'below'} ${PATTERN[found.id].levelName.toLowerCase()}`;

const HEADINGS = [
  ['Watch', 'c-watch'],
  ['Symbol', 'c-symbol'],
  ['Price', 'c-price'],
  ['Closing prices', 'c-chart'],
  ['Pattern', 'c-pattern'],
  ['Level', 'c-level'],
];

export default function PatternTable({ rows, watched, onToggleWatch, onOpen }) {
  return (
    <table className="stocks patterns">
      <thead>
        <tr>
          {HEADINGS.map(([label, className]) => (
            <th key={label} className={className}><span className={label === 'Watch' ? 'sr-only' : undefined}>{label}</span></th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const info = PATTERN[row.id];
          return (
            <tr key={`${row.symbol} ${row.id}`} onClick={() => onOpen(row.symbol, row.id)}>
              <td className="c-watch">
                <WatchButton on={watched.has(row.symbol)} symbol={row.symbol} onToggle={onToggleWatch} />
              </td>
              <td className="c-symbol">
                <button type="button" className="symbol-btn">{row.symbol}</button>
                <span className="sub">
                  {row.series !== 'EQ' && <span>Series {row.series}</span>}
                  {row.live && <span>Intraday</span>}
                </span>
              </td>
              <td className="c-price">
                <span className="value">{price(row.close)}</span>
                <span className={`sub ${tone(row.changePct)}`}>{pct(row.changePct)}</span>
              </td>
              <td className="c-chart">
                <Sparkline
                  className="spark pattern"
                  values={row.spark}
                  ceiling={{ level: row.level, above: row.status === 'broken', sessions: row.spark.length }}
                  label={`${row.symbol}: closing prices with the ${info.levelName.toLowerCase()} at ${price(row.level)}`}
                />
              </td>
              <td className="c-pattern">
                <span className="value">{info.name}</span>
                <span className="sub">
                  <span className={row.status === 'broken' ? 'state broken' : 'state'}>{stage(row)}</span>
                  {row.volRatio != null && <span>{times(row.volRatio)} volume</span>}
                </span>
              </td>
              <td className="c-level">
                <span className="value">{price(row.level)}</span>
                <span className="sub">{fromLevel(row)}</span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
