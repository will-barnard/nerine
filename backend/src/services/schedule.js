// Projected subscription deliveries, closures, and the reschedule plan.
//
// A delivery is identified by (email, original_date): the date the projection
// says it would land on. schedule_changes rows hang off that key to move or
// skip it. Because projection is deterministic from order history + overrides,
// the same key comes back on every request until a new import or an override
// changes the subscriber's rhythm — in which case a stale change simply stops
// matching and shows up in `orphanedChanges` so nothing disappears silently.

const { pool, getSetting } = require('../db');
const D = require('./dates');
const { listSubscribers, nextChargeAfter } = require('./subscriptions');

// How far outside the requested window to project, so deliveries moved into
// (or out of) the window by a change are still found.
const PAD_DAYS = 21;

function projectDeliveries(sub, from, to, today) {
  if (sub.status.value !== 'active') return [];
  const wd = sub.weekday.value;
  const out = [];

  // Charges already in the export that haven't been fulfilled yet.
  for (const c of sub.charges) {
    if (c.fulfillmentStatus !== 'pending' || c.financialStatus === 'refunded') continue;
    const date = D.nextWeekdayAfter(c.date, wd);
    if (date >= from && date <= to) {
      out.push({ originalDate: date, chargeDate: c.date, source: 'order', orderId: c.orderId, overdue: date < today });
    }
  }

  // Future charges rolled forward from the last real one.
  for (let k = 1; k < 400; k++) {
    const chargeDate = nextChargeAfter(sub.lastCharge, sub.cadence.kind, k);
    const date = D.nextWeekdayAfter(chargeDate, wd);
    if (date > to) break;
    if (date >= from) out.push({ originalDate: date, chargeDate, source: 'projected', orderId: null, overdue: false });
  }
  return out;
}

async function loadPlanState() {
  const [overrides, changes, deliveryWeekdays, closedWeekdays, capacity] = await Promise.all([
    pool.query('SELECT date, label, status FROM day_overrides ORDER BY date'),
    pool.query('SELECT * FROM schedule_changes ORDER BY original_date'),
    getSetting('delivery_weekdays', [4, 5, 6, 0]),
    getSetting('closed_weekdays', [1, 2]),
    getSetting('daily_capacity', 12),
  ]);
  return {
    overrides: overrides.rows,
    changes: changes.rows,
    deliveryWeekdays,
    closedWeekdays,
    capacity: Number(capacity) || 0,
  };
}

// The one place that decides whether the shop is open on a date:
// a per-date override wins, otherwise the weekly closed days apply.
function makeCalendar(state) {
  const overrideBy = new Map(state.overrides.map((o) => [o.date, o]));
  function dayStatus(date) {
    const o = overrideBy.get(date);
    const weeklyClosed = state.closedWeekdays.includes(D.weekday(date));
    if (o?.status === 'closed') return { closed: true, source: 'exception', label: o.label, weeklyClosed };
    if (o?.status === 'open') return { closed: false, source: 'exception', label: o.label, weeklyClosed };
    return { closed: weeklyClosed, source: weeklyClosed ? 'weekly' : null, label: '', weeklyClosed };
  }
  const isClosed = (date) => dayStatus(date).closed;
  // A normally-closed day opened as an exception is opened to get work out,
  // so it counts as a delivery day too.
  const isDeliveryDay = (date) => {
    const st = dayStatus(date);
    if (st.closed) return false;
    return state.deliveryWeekdays.includes(D.weekday(date)) || (st.source === 'exception' && st.weeklyClosed);
  };
  return { dayStatus, isClosed, isDeliveryDay };
}

async function buildSchedule({ from, to }) {
  const today = D.todayInShopTz();
  const [{ asOf, subscribers }, state] = await Promise.all([listSubscribers(), loadPlanState()]);
  const cal = makeCalendar(state);
  const changeBy = new Map(state.changes.map((c) => [`${c.email}|${c.original_date}`, c]));
  const usedChanges = new Set();

  const pFrom = D.addDays(from, -PAD_DAYS);
  const pTo = D.addDays(to, PAD_DAYS);

  const entries = [];
  for (const sub of subscribers) {
    for (const p of projectDeliveries(sub, pFrom, pTo, today)) {
      const key = `${sub.email}|${p.originalDate}`;
      const change = changeBy.get(key) || null;
      if (change) usedChanges.add(change.id);
      const date = change?.action === 'move' ? change.new_date : change?.action === 'skip' ? null : p.originalDate;
      entries.push({
        key,
        email: sub.email,
        name: sub.name,
        phone: sub.phone,
        address: sub.address,
        plan: sub.plan,
        cadence: sub.cadence.kind,
        needsReview: sub.needsReview,
        notes: sub.notes,
        ...p,
        date,
        change: change && {
          id: change.id,
          action: change.action,
          newDate: change.new_date,
          note: change.note,
          notified: change.notified,
        },
      });
    }
  }

  const inWindow = (d) => d && d >= from && d <= to;
  for (const e of entries) {
    // Only problems still needing a decision count as conflicts. A delivery
    // deliberately moved to an off day (say Wed 12/23) is a plan, not a problem.
    e.conflict = null;
    if (e.date && cal.isClosed(e.date)) e.conflict = 'closed';
    else if (e.date && !e.change && !cal.isDeliveryDay(e.date)) e.conflict = 'off-day';
  }

  const days = [];
  for (const date of D.eachDay(from, to)) {
    const dayEntries = entries.filter((e) => e.date === date);
    const skipped = entries.filter((e) => e.change?.action === 'skip' && e.originalDate === date);
    const count = dayEntries.length;
    const st = cal.dayStatus(date);
    days.push({
      date,
      weekday: D.weekday(date),
      isDeliveryDay: cal.isDeliveryDay(date),
      // source 'weekly' = a regular closed day; 'exception' = set for this date.
      closed: st.closed ? { label: st.label, source: st.source } : null,
      openException: !st.closed && st.source === 'exception' ? { label: st.label } : null,
      count,
      revenue: dayEntries.reduce((s, e) => s + (e.plan.price || 0), 0),
      overCapacity: state.capacity > 0 && count > state.capacity,
      entries: dayEntries.sort((a, b) => a.name.localeCompare(b.name)),
      skipped,
    });
  }

  // Everything in the window that has a decision or needs one — the
  // reschedule worklist.
  const worklist = entries
    .filter((e) => inWindow(e.originalDate) || inWindow(e.date))
    .filter((e) => e.conflict || e.change)
    .sort((a, b) => (a.originalDate < b.originalDate ? -1 : 1) || a.name.localeCompare(b.name));

  const orphanedChanges = state.changes.filter(
    (c) => !usedChanges.has(c.id) && (inWindow(c.original_date) || inWindow(c.new_date))
  );

  const result = {
    from,
    to,
    today,
    asOf,
    staleDays: D.diffDays(asOf, today),
    settings: { deliveryWeekdays: state.deliveryWeekdays, closedWeekdays: state.closedWeekdays, capacity: state.capacity },
    overrides: state.overrides,
    days,
    worklist,
    orphanedChanges,
    summary: {
      deliveries: days.reduce((s, d) => s + d.count, 0),
      conflicts: worklist.filter((e) => e.conflict).length,
      changes: worklist.filter((e) => e.change).length,
      unnotified: worklist.filter((e) => e.change && !e.change.notified).length,
    },
  };
  for (const e of worklist) e.suggestions = suggestionsFor(e.originalDate, result, today, cal);
  for (const e of worklist) {
    const st = cal.dayStatus(e.originalDate);
    e.originalDay = { closed: st.closed, source: st.source, label: st.label };
  }
  return result;
}

// Nearest open day before and the next delivery day after a date, for the
// "move to…" suggestions. Earlier looks at any day the shop is open (with
// Mon/Tue closed, Thu 12/24 suggests Wed 12/23); later sticks to delivery days.
function suggestionsFor(date, schedule, today, cal) {
  const load = new Map(schedule.days.map((d) => [d.date, d.count]));
  let earlier = null;
  for (let i = 1; i <= 7; i++) {
    const d = D.addDays(date, -i);
    if (d < today) break;
    if (!cal.isClosed(d)) {
      earlier = d;
      break;
    }
  }
  let later = null;
  for (let i = 1; i <= 14; i++) {
    const d = D.addDays(date, i);
    if (cal.isDeliveryDay(d)) {
      later = d;
      break;
    }
  }
  return {
    earlier: earlier && { date: earlier, load: load.get(earlier) ?? null },
    later: later && { date: later, load: load.get(later) ?? null },
  };
}

module.exports = { buildSchedule, projectDeliveries, suggestionsFor, loadPlanState, makeCalendar };
