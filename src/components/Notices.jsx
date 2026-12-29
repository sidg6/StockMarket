import { timeLeft } from '../format.js';

export default function Notices({ status, offline, error, onDismiss }) {
  const scan = status?.scan;
  return (
    <>
      {status?.demo && (
        <p className="notice sample">
          <strong>Sample data.</strong> These companies and prices are made up.
          {status.preview
            ? ' Scanning real NSE data needs the app running on your computer.'
            : <> Start without <code>--demo</code> to use NSE data.</>}
        </p>
      )}
      {offline && (
        <p className="notice problem" role="alert">
          Can't reach the Breakout Desk server. Start it with <code>npm start</code>.
        </p>
      )}
      {error && (
        <p className="notice problem" role="alert">
          {error} <button type="button" className="text-btn" onClick={onDismiss}>Dismiss</button>
        </p>
      )}
      {scan?.running && (
        <div className="progress" role="status">
          <span>
            {scan.phase}
            {scan.total > 0 && `, ${scan.done} of ${scan.total}`}
            {scan.secondsLeft != null && `, ${timeLeft(scan.secondsLeft)}`}
          </span>
          <progress max={scan.total || undefined} value={scan.total ? scan.done : undefined} />
        </div>
      )}
      {!scan?.running && scan?.error && (
        <p className="notice problem" role="alert">The last scan stopped: {scan.error}</p>
      )}
    </>
  );
}
