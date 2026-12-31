export const TABS = [
  ['scanner', 'Scanner'],
  ['bullish', 'Bullish'],
  ['bearish', 'Bearish'],
  ['watchlist', 'Watchlist'],
  ['market', 'Market'],
  ['history', 'History'],
  ['data', 'Data'],
];

function connectionSummary(status, offline) {
  if (offline) return ['bad', 'Server offline'];
  if (!status) return ['wait', 'Connecting'];
  if (status.demo) return ['wait', 'Sample data'];
  const states = [status.connection.eod.state, status.connection.live.state];
  if (states.every((s) => s === 'ok')) return ['good', 'NSE connected'];
  if (states.every((s) => s === 'error')) return ['bad', 'NSE unreachable'];
  if (states.includes('error')) return ['warn', 'NSE partly reachable'];
  return ['wait', 'Checking NSE'];
}

export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
      <path className="logo-ceiling" d="M3 13h26" />
      <path className="logo-price" d="M3 27l7-7 5 3 6-10" />
      <path className="logo-break" d="M21 13l5-8" />
    </svg>
  );
}

export default function Header({ tab, status, offline, watchCount, onScan }) {
  const running = Boolean(status?.scan.running);
  const [level, text] = connectionSummary(status, offline);
  return (
    <header className="topbar">
      <div className="topbar-row">
        <a className="brand" href="#/scanner">
          <Logo />
          <span>Breakout Desk</span>
        </a>
        <span className={`connection ${level}`}>
          <span className={`dot ${level}`} aria-hidden="true" />
          {text}
        </span>
        <button type="button" className="btn scan" onClick={onScan} disabled={running || offline || status?.preview}>
          {running ? 'Scanning' : 'Scan market'}
        </button>
      </div>
      <nav className="tabs" aria-label="Sections">
        {TABS.map(([id, label]) => (
          <a key={id} href={`#/${id}`} aria-current={tab === id ? 'page' : undefined}>
            {label}
            {id === 'watchlist' && watchCount > 0 && <span className="badge">{watchCount}</span>}
          </a>
        ))}
      </nav>
    </header>
  );
}
