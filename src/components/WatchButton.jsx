export default function WatchButton({ on, symbol, onToggle, withLabel = false }) {
  return (
    <button
      type="button"
      className={withLabel ? 'btn watch labelled' : 'watch'}
      aria-pressed={on}
      aria-label={`Watch ${symbol}`}
      onClick={(event) => {
        event.stopPropagation();
        onToggle(symbol);
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3.6l2.5 5.3 5.8.8-4.2 4 1 5.7L12 16.7l-5.1 2.7 1-5.7-4.2-4 5.8-.8z" />
      </svg>
      {withLabel && <span>{on ? 'Watching' : 'Watch'}</span>}
    </button>
  );
}
