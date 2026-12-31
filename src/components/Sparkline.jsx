// Recent closing prices, with a level drawn only across the window it was measured on.
export default function Sparkline({ values, ceiling, label, className = 'spark' }) {
  if (!values || values.length < 2) return null;
  const width = 180;
  const height = 44;
  const pad = 4;
  const level = ceiling?.level;
  const low = Math.min(...values, level ?? Infinity);
  const high = Math.max(...values, level ?? -Infinity);
  const n = values.length;
  const x = (i) => pad + (i / (n - 1)) * (width - pad * 2);
  const y = (v) => height - pad - ((v - low) / (high - low || 1)) * (height - pad * 2);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const from = ceiling ? Math.max(0, n - 1 - ceiling.sessions) : 0;

  return (
    <svg className={className} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
      {level != null && <line className="spark-ceiling" x1={x(from)} x2={x(n - 1)} y1={y(level)} y2={y(level)} />}
      <path className="spark-line" d={line} />
      {ceiling?.above && (
        <path className="spark-break" d={`M${x(n - 2)} ${y(values[n - 2])}L${x(n - 1)} ${y(values[n - 1])}`} />
      )}
      {/* A zero-length path with a round cap stays circular when the chart is stretched. */}
      <path className={ceiling?.above ? 'spark-dot broke' : 'spark-dot'} d={`M${x(n - 1)} ${y(values[n - 1])}h0.001`} />
    </svg>
  );
}
