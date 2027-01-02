import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { count, fullDay, plural } from '../format.js';

const FIELDS = [
  ['minPrice', 'Minimum price (₹)', 'Skips penny stocks.'],
  ['minTurnoverCr', 'Minimum turnover (₹ Cr)', 'Skips stocks that are hard to buy and sell.'],
  ['near52wPct', 'Within this % of the 52-week high', 'Stocks this close get their history checked.'],
  ['minDayGainPct', 'Or up at least this % today', 'Strong movers are checked too.'],
  ['maxCandidates', 'Most stocks in a full scan', 'More finds more, and takes longer.'],
];

function Settings() {
  const [form, setForm] = useState(null);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    api.settings().then(
      (r) => setForm({ ...r.settings, extraSymbols: r.settings.extraSymbols.join(', ') }),
      (e) => setMessage({ text: e.message, bad: true }),
    );
  }, []);

  const set = (key, value) => {
    setForm({ ...form, [key]: value });
    setMessage(null);
  };
  const save = async (event) => {
    event.preventDefault();
    try {
      const { settings } = await api.saveSettings({ ...form, extraSymbols: form.extraSymbols.split(/[\s,]+/).filter(Boolean) });
      setForm({ ...settings, extraSymbols: settings.extraSymbols.join(', ') });
      setMessage({ text: 'Settings saved. They apply from the next scan.' });
    } catch (e) {
      setMessage({ text: e.message, bad: true });
    }
  };

  return (
    <section>
      <h2>Scan settings</h2>
      <p className="fine">These decide which stocks a scan looks at. The scanner filters only narrow what was found.</p>
      {!form ? <p className="loading">{message?.text ?? 'Loading settings.'}</p> : (
        <form className="settings" onSubmit={save}>
          {FIELDS.map(([key, label, hint]) => (
            <label key={key} className="field">
              <span>{label}</span>
              <input type="number" min="0" step="any" value={form[key]} onChange={(e) => set(key, e.target.value)} />
              <small>{hint}</small>
            </label>
          ))}
          <label className="field span">
            <span>Always check these symbols</span>
            <input type="text" value={form.extraSymbols} onChange={(e) => set('extraSymbols', e.target.value)} placeholder="TCS, INFY" />
          </label>
          <label className="check span">
            <input type="checkbox" checked={form.includeBE} onChange={(e) => set('includeBE', e.target.checked)} />
            <span>Include BE series (trade-for-trade stocks)</span>
          </label>
          <div className="span">
            <button type="submit" className="btn primary">Save settings</button>
            {message && <span role="status" className={message.bad ? 'saved down' : 'saved'}>{message.text}</span>}
          </div>
        </form>
      )}
    </section>
  );
}

const KINDS = { margin: ['margin report', 'stock', 'stocks'], shares: ['share counts', 'company', 'companies'] };
const holds = (type, { date, stocks }) => {
  const [, one, many] = KINDS[type];
  return `${fullDay(date)}, ${count(stocks)} ${plural(stocks, one, many)}`;
};

/** NSE's two files behind "Margin funding" on a stock. They are added by hand. */
function MarginFiles({ preview }) {
  const [loaded, setLoaded] = useState(null);
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.margin().then(setLoaded, () => {});
  }, []);

  const add = async (event) => {
    const input = event.target;
    const files = [...input.files];
    input.value = ''; // so the same file can be chosen again
    setBusy(true);
    setResults([]);
    const say = (text, bad) => setResults((list) => [...list, { text, bad }]);
    for (const file of files) {
      try {
        const reply = await api.addMarginFile(file);
        setLoaded(reply);
        for (const { type, warning, ...added } of reply.added) {
          say(`Added ${file.name}: ${KINDS[type][0]} for ${holds(type, added)}.`);
          if (warning) say(warning, true);
        }
      } catch (e) {
        say(`${file.name}: ${e.message}`, true);
      }
    }
    setBusy(false);
  };

  return (
    <section>
      <h2>Margin funding</h2>
      <p>
        To see how much of a share is margin funded, add two files from NSE. NSE's website terms don't allow the app to
        download them itself.
      </p>
      <ol className="steps">
        <li>Open <a href="https://www.nseindia.com/all-reports" target="_blank" rel="noreferrer">All Reports on nseindia.com</a>.</li>
        <li>Download <b>CM - Margin Trading Disclosure</b>. There is a new one every trading day.</li>
        <li>
          Download <b>CM - Bhavcopy (PR.zip)</b>. It has each company's number of shares. Get it the first time, then now
          and then, and after a split or bonus.
        </li>
        <li>Add both files here. Don't rename them.</li>
      </ol>
      {preview ? <p className="fine">Files are added in the installed app. This preview shows made-up figures.</p> : (
        <>
          <label className={busy ? 'btn primary file-pick busy' : 'btn primary file-pick'}>
            {busy ? 'Adding' : 'Add files'}
            <input type="file" multiple accept=".zip,.csv" onChange={add} disabled={busy} />
          </label>
          <ul className="added" role="status">
            {results.map((r, i) => <li key={i} className={r.bad ? 'notice problem' : 'notice'}>{r.text}</li>)}
          </ul>
        </>
      )}
      {loaded && (
        <ul className="rows">
          {[['margin', 'Margin report'], ['shares', 'Share counts']].map(([type, label]) => (
            <li key={type}>
              <span className={`dot ${loaded[type] ? 'good' : 'wait'}`} aria-hidden="true" />
              <span>{label}</span>
              <span className="fine">{loaded[type] ? holds(type, loaded[type]) : 'None added yet'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const SERVER_NAMES = { eod: 'End-of-day server', live: 'Live server' };

export default function DataTab({ status, scan }) {
  const storage = status?.storage;
  return (
    <div className="page">
      <h1>Data</h1>

      <section>
        <h2>{status?.hosted ? 'Saved on Netlify' : 'Saved on your computer'}</h2>
        {status?.preview ? (
          <p>
            The installed app saves everything it fetches to a data folder: price history, each day's scan and the
            full market list. You can download it all from here.
          </p>
        ) : storage && (
          <p>
            Price history for <b>{count(storage.symbols)}</b> {plural(storage.symbols, 'stock')},{' '}
            <b>{count(storage.scans)}</b> daily {plural(storage.scans, 'scan')} and <b>{count(storage.marketDays)}</b>{' '}
            full market {plural(storage.marketDays, 'list')}, in <code>{storage.folder}</code>.
          </p>
        )}
        {!status?.preview && (
          <p className="button-row">
            <a className="btn" href="/api/export" download>Download all data (JSON)</a>
            {scan && !scan.partial && <a className="btn" href="/api/export?type=csv" download>Download latest full scan (CSV)</a>}
          </p>
        )}
      </section>

      <MarginFiles preview={Boolean(status?.preview)} />

      <Settings />

      <section>
        <h2>NSE connection</h2>
        {status?.demo ? <p>Sample mode. Nothing is being requested from NSE.</p> : (
          <ul className="rows">
            {status && Object.entries(status.connection).map(([key, c]) => (
              <li key={key}>
                <span className={`dot ${c.state === 'ok' ? 'good' : c.state === 'error' ? 'bad' : 'wait'}`} aria-hidden="true" />
                <span>{SERVER_NAMES[key]}</span>
                <span className="fine">
                  {c.state === 'ok' ? `Connected, ${c.tools} tools` : c.state === 'error' ? c.message : 'Checking'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>About this data</h2>
        <p>
          NSE provides it for information and learning. It is not meant for real-time trading, investment advice or
          commercial products. Live prices are 1 to 3 minutes behind.
        </p>
        <p>
          <a href="https://www.nseindia.com/static/nse-terms-of-use" target="_blank" rel="noreferrer">NSE terms of use</a>
        </p>
      </section>
    </div>
  );
}
