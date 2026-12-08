// Calendar-day helpers on 'YYYY-MM-DD' strings.
//
// Everything is done in UTC on purpose: these are shop calendar days, not
// instants, so pinning to UTC midnight means DST and the server's own TZ can
// never shift a date. The one place a real instant becomes a date is
// todayInShopTz(), and Postgres does the same conversion for stored timestamps.

const SHOP_TZ = process.env.SHOP_TZ || 'America/Chicago';
const DAY_MS = 86400000;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const toUtc = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);

const addDays = (iso, n) => fromUtc(toUtc(iso) + n * DAY_MS);
const diffDays = (a, b) => Math.round((toUtc(b) - toUtc(a)) / DAY_MS); // b - a
const weekday = (iso) => new Date(toUtc(iso)).getUTCDay(); // 0 = Sunday

// Same day-of-month n months later, clamped (Jan 31 + 1 month = Feb 28/29),
// which is how card-billing subscriptions generally roll forward.
function addMonths(iso, n, anchorDay = +iso.slice(8, 10)) {
  const y = +iso.slice(0, 4);
  const m = +iso.slice(5, 7) - 1 + n;
  const ty = y + Math.floor(m / 12);
  const tm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return fromUtc(Date.UTC(ty, tm, Math.min(anchorDay, last)));
}

// First date strictly after iso that falls on weekday wd.
function nextWeekdayAfter(iso, wd) {
  const delta = ((wd - weekday(iso) + 7) % 7) || 7;
  return addDays(iso, delta);
}

// Monday of iso's week, for grouping a calendar into rows.
const weekStart = (iso) => addDays(iso, -((weekday(iso) + 6) % 7));

function todayInShopTz() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: SHOP_TZ }).format(new Date());
}

const isIsoDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toUtc(s));

function* eachDay(from, to) {
  for (let d = from; d <= to; d = addDays(d, 1)) yield d;
}

module.exports = {
  SHOP_TZ,
  WEEKDAYS,
  addDays,
  diffDays,
  weekday,
  addMonths,
  nextWeekdayAfter,
  weekStart,
  todayInShopTz,
  isIsoDate,
  eachDay,
};
