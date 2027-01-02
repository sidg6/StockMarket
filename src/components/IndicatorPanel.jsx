import { useState } from 'react';
import { addItem, candlesNeeded, cannotAdd, INDICATOR, INDICATORS, keyClass, title } from '../chartIndicators.js';

/** A number that takes effect as soon as what has been typed is usable. */
function NumberField({ spec, value, onCommit }) {
  const [draft, setDraft] = useState(null); // what is being typed
  const change = (event) => {
    const text = event.target.value;
    setDraft(text);
    const n = Number(text);
    if (text !== '' && n >= spec.min && n <= spec.max) onCommit(spec.step ? n : Math.round(n));
  };
  return (
    <label>
      <span>{spec.label}</span>
      <input type="number" min={spec.min} max={spec.max} step={spec.step ?? 1} value={draft ?? value} onChange={change} onBlur={() => setDraft(null)} />
    </label>
  );
}

/** The column beside the chart: what is on it, and what can be added. */
export default function IndicatorPanel({ items, onChange, onClose, candles, unit }) {
  const set = (id, key, value) => onChange(items.map((i) => (i.id === id ? { ...i, params: { ...i.params, [key]: value } } : i)));

  return (
    <aside className="indicators" aria-label="Indicators">
      <div className="indicators-head">
        <h3>Indicators</h3>
        <button type="button" className="btn" onClick={onClose}>Done</button>
      </div>

      <h4>On the chart</h4>
      {items.length === 0 && <p className="fine">Nothing yet. Add from the list below.</p>}
      <ul className="on-chart">
        {items.map((item) => {
          const needed = candlesNeeded(item);
          return (
            <li key={item.id}>
              <div className="on-chart-name">
                <i className={keyClass(item)} />
                <b>{title(item)}</b>
                <button type="button" className="text-btn" aria-label={`Remove ${title(item)}`} onClick={() => onChange(items.filter((i) => i.id !== item.id))}>Remove</button>
              </div>
              {INDICATOR[item.type].params.length > 0 && (
                <div className="params">
                  {INDICATOR[item.type].params.map((spec) => (
                    <NumberField key={spec.key} spec={spec} value={item.params[spec.key]} onCommit={(value) => set(item.id, spec.key, value)} />
                  ))}
                </div>
              )}
              {needed > candles && <p className="fine">Needs {needed} {unit} candles. There are {candles}.</p>}
            </li>
          );
        })}
      </ul>

      <h4>Add</h4>
      <ul className="add-list">
        {INDICATORS.map((info) => {
          const blocked = cannotAdd(items, info.type);
          return (
            <li key={info.type}>
              <button type="button" disabled={Boolean(blocked)} onClick={() => onChange(addItem(items, info.type))}>
                <b>{info.name}</b>
                <span>{blocked ?? info.about}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
