import { useState } from 'react';
import { api } from '../api.js';
import { fullDay, pct, price, times, tone } from '../format.js';
import { useLoad } from '../hooks.js';

function DayDetail({ date, stamp, onOpen }) {
  const { data, error } = useLoad(() => api.historyDay(date), `${date}|${stamp}`);
  if (error) return <p className="notice problem">{error}</p>;
  if (!data) return <p className="loading">Loading signals.</p>;
  return (
    <section>
      <h2>Signals on {fullDay(date)}</h2>
      {data.rows.length === 0 ? <p>No stock in this scan closed above a ceiling on 1.5 times its usual volume.</p> : (
        <div className="scroll-x">
          <table className="plain">
            <thead>
              <tr><th>Symbol</th><th>Broke</th><th>Volume</th><th>Close then</th><th>Latest close</th><th>Since</th></tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.symbol}>
                  <td><button type="button" className="symbol-btn" onClick={() => onOpen(r.symbol)}>{r.symbol}</button></td>
                  <td>{r.ceiling}</td>
                  <td>{times(r.volRatio)}</td>
                  <td>{price(r.signalClose)}</td>
                  <td>{r.latestClose ? price(r.latestClose) : 'No later close'}</td>
                  <td className={tone(r.returnPct)}>{pct(r.returnPct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function HistoryTab({ scanDate, onOpen }) {
  const { data, error } = useLoad(api.history, `history|${scanDate}`);
  const [picked, setPicked] = useState(null);
  const days = data?.days ?? [];
  // Open on the newest day that already has a result to show.
  const date = picked ?? days.find((d) => d.measured > 0)?.date ?? days[0]?.date;

  return (
    <div className="page wide">
      <h1>History</h1>
      <p className="lede">
        Every full scan is saved. A signal is a close above a 20-day, 50-day or 52-week high on at least 1.5 times average volume.
        Moves run from that close to the latest saved close, without trading costs.
      </p>
      {error && <p className="notice problem">{error}</p>}
      {!data && !error && <p className="loading">Reading saved scans.</p>}
      {data && days.length === 0 && <div className="empty"><h2>Nothing saved yet</h2><p>Run a scan and it will appear here.</p></div>}
      {days.length > 0 && (
        <div className="history">
          <table className="plain selectable">
            <thead>
              <tr><th>Scan date</th><th>Signals</th><th>Higher since</th><th>Median move</th></tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date} className={d.date === date ? 'selected' : undefined} onClick={() => setPicked(d.date)}>
                  <td>
                    <button type="button" className="symbol-btn" aria-pressed={d.date === date}>{fullDay(d.date)}</button>
                    {d.intraday && <span className="sub">Intraday</span>}
                  </td>
                  <td>{d.signals}</td>
                  <td>{d.measured ? `${d.rising} of ${d.measured}` : 'Too early'}</td>
                  <td className={tone(d.medianPct)}>{d.measured ? pct(d.medianPct) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {date && <DayDetail date={date} stamp={scanDate} onOpen={onOpen} />}
        </div>
      )}
    </div>
  );
}
