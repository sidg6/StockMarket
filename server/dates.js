const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const pad = (n) => String(n).padStart(2, '0');

export function toIsoDate(value) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[-\s/]([a-z]{3})[a-z]*[-\s/](\d{4})/i);
  if (m && MONTHS.includes(m[2].toLowerCase())) {
    return `${m[3]}-${pad(MONTHS.indexOf(m[2].toLowerCase()) + 1)}-${pad(m[1])}`;
  }
  m = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** Calendar date in India for a timestamp that carries a time zone. */
export function istDate(value) {
  const s = String(value ?? '');
  if (s.includes('T') && /(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
  }
  return toIsoDate(s);
}

export const istNow = () => new Date(Date.now() + IST_OFFSET_MS); // read with getUTC*()
export const todayIst = () => istNow().toISOString().slice(0, 10);

export function monthsBefore(isoDate, months) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

export const dayBefore = (isoDate) =>
  new Date(Date.parse(`${isoDate}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);

export const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / 86400000;
