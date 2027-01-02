const number = (digits) => new Intl.NumberFormat('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const whole = number(0);
const paise = number(2);

export const price = (v) => (v == null ? '–' : `₹${paise.format(v)}`);
export const count = (v) => (v == null ? '–' : whole.format(v));
export const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);
export const timeLeft = (seconds) => (seconds < 60 ? 'less than a minute left' : `about ${Math.round(seconds / 60)} min left`);
export const pct = (v, digits = 2) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}%`);
export const times = (v) => (v == null ? '–' : `${v >= 10 ? Math.round(v) : v.toFixed(1)}×`);
export const crore = (v) => (v == null ? '–' : `₹${v >= 100 ? whole.format(v) : v.toFixed(1)} Cr`);
export const shares = (v) => {
  if (v == null) return '–';
  if (v >= 1e7) return `${(v / 1e7).toFixed(2)} Cr`;
  if (v >= 1e5) return `${(v / 1e5).toFixed(2)} L`;
  return whole.format(v);
};

const dates = (options) => new Intl.DateTimeFormat('en-IN', { ...options, timeZone: 'UTC' });
const dayMonth = dates({ day: 'numeric', month: 'short' });
const full = dates({ day: 'numeric', month: 'short', year: 'numeric' });
const monthOnly = dates({ month: 'short' });
const asDate = (iso) => new Date(`${iso}T00:00:00Z`);

export const day = (iso) => (iso ? dayMonth.format(asDate(iso)) : '–');
export const fullDay = (iso) => (iso ? full.format(asDate(iso)) : '–');
export const month = (iso) => monthOnly.format(asDate(iso));
const monthShortYear = dates({ month: 'short', year: '2-digit' });
const monthFullYear = dates({ month: 'long', year: 'numeric' });
export const monthAndYear = (iso) => monthShortYear.format(asDate(iso));
export const longMonth = (iso) => monthFullYear.format(asDate(iso));
export const tone = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

// A moment in the viewer's own time zone, such as 10:05 am.
const timeOfDay = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });
export const clock = (stamp) => timeOfDay.format(new Date(stamp));
