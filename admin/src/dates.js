// Calendar-day helpers on 'YYYY-MM-DD' strings, pinned to UTC so the browser's
// time zone never shifts a date. Mirrors backend/src/services/dates.js.

const DAY_MS = 86400000;
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WD_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const toUtc = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (iso, n) => fromUtc(toUtc(iso) + n * DAY_MS);
export const diffDays = (a, b) => Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
export const weekday = (iso) => new Date(toUtc(iso)).getUTCDay();
export const weekStart = (iso) => addDays(iso, -((weekday(iso) + 6) % 7));

export function todayLocal() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
}

// "Thu Dec 24"
export function fmtDay(iso) {
  if (!iso) return '—';
  return `${WD_SHORT[weekday(iso)]} ${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}`;
}
// "Dec 24"
export function fmtShort(iso) {
  if (!iso) return '—';
  return `${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}`;
}
// "Dec 24, 2026"
export function fmtLong(iso) {
  if (!iso) return '—';
  return `${fmtShort(iso)}, ${iso.slice(0, 4)}`;
}

export const money = (n) => (n === null || n === undefined ? '—' : `$${Math.round(n).toLocaleString()}`);

export const cadenceLabel = { weekly: 'Weekly', biweekly: 'Every 2 weeks', monthly: 'Monthly' };
