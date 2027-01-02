import { fullDay, pct, plural, price } from '../format.js';

const often = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const happened = (level) => [level.rejected > 0 && `turned down ${often(level.rejected)}`, level.bounced > 0 && `bounced up ${often(level.bounced)}`]
  .filter(Boolean)
  .join(', ');

/** The levels drawn on the chart, in words. */
export default function LevelList({ levels, close, count, unit }) {
  const sides = [
    ['resistance', 'Resistance (above)', levels.resistance, 'No turning point above the price in this period.'],
    ['support', 'Support (below)', levels.support, 'No turning point below the price in this period.'],
  ];
  return (
    <section className="level-list">
      <h3>Support and resistance</h3>
      <p className="fine">
        Found in the last {count} {unit} {plural(count, 'candle')}. A turn counts when {levels.swing} candles on each side of it confirm it.
      </p>
      {sides.map(([side, heading, found, none]) => (
        <table className="plain" key={side}>
          <thead>
            <tr><th><i className={`key ${side}`} />{heading}</th><th>Distance</th><th>What happened there</th></tr>
          </thead>
          <tbody>
            {found.length === 0 && <tr><td colSpan="3" className="fine">{none}</td></tr>}
            {found.map((level) => (
              <tr key={level.price}>
                <td><b>{price(level.price)}</b>{level.testing && <span className="state">Price is here</span>}</td>
                <td>{pct((level.price / close - 1) * 100, 1)}</td>
                <td>Price {happened(level)}<span className="fine">, last on {fullDay(level.lastDate)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </section>
  );
}
