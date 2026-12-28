import { useState } from 'react';
import { api } from '../api.js';
import { count, day, fullDay, pct, price, tone } from '../format.js';
import { useLoad } from '../hooks.js';

function Breadth({ breadth }) {
  const total = breadth.advances + breadth.declines + (breadth.unchanged ?? 0) || 1;
  const parts = [
    ['up', 'Rose', breadth.advances],
    ['flat', 'Unchanged', breadth.unchanged ?? 0],
    ['down', 'Fell', breadth.declines],
  ];
  return (
    <section>
      <h2>How many stocks rose or fell on {fullDay(breadth.date)}</h2>
      <div className="split" role="img" aria-label={parts.map(([, label, n]) => `${label} ${n}`).join(', ')}>
        {parts.map(([key, label, n]) => n > 0 && <span key={key} className={`split-${key}`} style={{ flexGrow: n / total }} title={`${label}: ${n}`} />)}
      </div>
      <dl className="split-figures">
        {parts.map(([key, label, n]) => (
          <div key={key}>
            <dt><i className={`key box split-${key}`} />{label}</dt>
            <dd>{count(n)}</dd>
          </div>
        ))}
        <div>
          <dt>Rose per stock that fell</dt>
          <dd>{breadth.adRatio?.toFixed(2) ?? '–'}</dd>
        </div>
      </dl>
    </section>
  );
}

function BreadthHistory({ days }) {
  const ordered = [...days].reverse();
  const [active, setActive] = useState(null);
  const shown = ordered[active ?? ordered.length - 1];
  const biggest = Math.max(1, ...ordered.map((d) => Math.abs(d.advances - d.declines)));
  return (
    <section>
      <h2>Net risers, last {ordered.length} saved days</h2>
      <p className="readout">
        <span className="readout-date">{fullDay(shown.date)}</span>
        <span>Rose <b>{count(shown.advances)}</b></span>
        <span>Fell <b>{count(shown.declines)}</b></span>
        <span className={tone(shown.advances - shown.declines)}>Net {shown.advances > shown.declines ? '+' : '−'}{count(Math.abs(shown.advances - shown.declines))}</span>
      </p>
      <div className="columns" onPointerLeave={() => setActive(null)}>
        {ordered.map((d, i) => {
          const net = d.advances - d.declines;
          return (
            <button
              key={d.date}
              type="button"
              className="column"
              aria-label={`${fullDay(d.date)}: ${d.advances} rose, ${d.declines} fell`}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onClick={() => setActive(i)}
            >
              <span className="half top">{net > 0 && <span className="bar up" style={{ height: `${(net / biggest) * 100}%` }} />}</span>
              <span className="half bottom">{net < 0 && <span className="bar down" style={{ height: `${(-net / biggest) * 100}%` }} />}</span>
            </button>
          );
        })}
      </div>
      <p className="axis-ends"><span>{day(ordered[0].date)}</span><span>{day(ordered.at(-1).date)}</span></p>
    </section>
  );
}

function Leaders({ title, note, rows, onOpen }) {
  return (
    <section>
      <h2>{title}</h2>
      <p className="fine">{note}</p>
      {!rows ? <p className="fine">Not available right now.</p> : (
        <ul className="rows leaders">
          {rows.map((r) => (
            <li key={r.symbol}>
              <button type="button" className="symbol-btn" onClick={() => onOpen(r.symbol)}>{r.symbol}</button>
              <span>{price(r.ltp)}</span>
              <span className={tone(r.changePct)}>{pct(r.changePct)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function MarketTab({ onOpen }) {
  const { data, error, loading, reload } = useLoad(api.market, 'market');
  return (
    <div className="page wide">
      <div className="page-head">
        <h1>Market</h1>
        <button type="button" className="btn" onClick={reload} disabled={loading}>{loading ? 'Refreshing' : 'Refresh'}</button>
      </div>
      {error && <p className="notice problem" role="alert">{error}</p>}
      {data?.errors.map((e) => <p key={e} className="notice problem">{e}</p>)}
      {!data && loading && <p className="loading">Asking NSE.</p>}
      {data && (
        <>
          <div className="two">
            {data.breadth && <Breadth breadth={data.breadth} />}
            {data.days.length > 1 && <BreadthHistory days={data.days} />}
          </div>
          <div className="three">
            <Leaders title="Top gainers" note="Live, 1 to 3 minutes delayed" rows={data.movers?.gainers} onOpen={onOpen} />
            <Leaders title="Top losers" note="Live, 1 to 3 minutes delayed" rows={data.movers?.losers} onOpen={onOpen} />
            <Leaders title="Most traded by value" note="End of day" rows={data.topValue} onOpen={onOpen} />
          </div>
        </>
      )}
    </div>
  );
}
