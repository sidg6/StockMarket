import { DEFAULT_FILTERS, LEVELS } from '../filters.js';

function Choices({ legend, name, value, options, onChange }) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="choices">
        {options.map(([option, label]) => (
          <label key={option}>
            <input type="radio" name={name} checked={value === option} onChange={() => onChange(option)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const Check = ({ label, checked, onChange, disabled }) => (
  <label className="check">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span>{label}</span>
  </label>
);

const Field = ({ label, value, onChange, placeholder }) => (
  <label className="field">
    <span>{label}</span>
    <input type="number" inputMode="decimal" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
  </label>
);

export default function FilterPanel({ filters, onChange }) {
  const set = (key) => (value) => onChange({ ...filters, [key]: value });
  return (
    <form className="filters" onSubmit={(e) => e.preventDefault()}>
      <Choices legend="Broke above" name="ceiling" value={filters.ceiling} options={LEVELS} onChange={set('ceiling')} />
      <Check label="Only first close above" checked={filters.freshOnly} disabled={filters.ceiling === 'near'} onChange={set('freshOnly')} />

      <Choices
        legend="Volume against 20-day average"
        name="volume"
        value={filters.minVolRatio}
        options={[[0, 'Any'], [1.5, '1.5×'], [2, '2×'], [3, '3×']]}
        onChange={set('minVolRatio')}
      />

      <fieldset>
        <legend>Price (₹)</legend>
        <div className="pair">
          <Field label="From" value={filters.minPrice} onChange={set('minPrice')} placeholder="Any" />
          <Field label="To" value={filters.maxPrice} onChange={set('maxPrice')} placeholder="Any" />
        </div>
      </fieldset>

      <fieldset>
        <legend>Limits</legend>
        <div className="pair">
          <Field label="Turnover, ₹ Cr ≥" value={filters.minTurnover} onChange={set('minTurnover')} placeholder="Any" />
          <Field label="Day change % ≥" value={filters.minChange} onChange={set('minChange')} placeholder="Any" />
          <Field label="RSI ≤" value={filters.maxRsi} onChange={set('maxRsi')} placeholder="Any" />
          <Field label="20-day range % ≤" value={filters.maxBase} onChange={set('maxBase')} placeholder="Any" />
        </div>
        <p className="fine">A smaller 20-day range means a tighter base.</p>
      </fieldset>

      <fieldset>
        <legend>Trend</legend>
        <Check label="Above 50-day average" checked={filters.above50} onChange={set('above50')} />
        <Check label="Above 200-day average" checked={filters.above200} onChange={set('above200')} />
      </fieldset>

      <label className="field">
        <span>Min score: {filters.minScore || 'any'}</span>
        <input type="range" min="0" max="90" step="5" value={filters.minScore} onChange={(e) => set('minScore')(Number(e.target.value))} />
      </label>

      <Check label="Watchlist only" checked={filters.watchedOnly} onChange={set('watchedOnly')} />

      <button type="button" className="btn" onClick={() => onChange(DEFAULT_FILTERS)}>Reset filters</button>
    </form>
  );
}
