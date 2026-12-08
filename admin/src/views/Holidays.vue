<script setup>
import { computed, onMounted, ref } from 'vue';
import { useSchedule } from '../stores/schedule';
import { downloadUrl } from '../api';
import { WD_SHORT, WEEKDAYS, addDays, diffDays, fmtDay, money, todayLocal, weekStart, weekday, cadenceLabel } from '../dates';

const store = useSchedule();
const error = ref('');
const flash = ref('');
const newOverride = ref({ date: '', label: '', status: 'closed' });
const pickDate = ref({}); // entry.key -> date typed in the "other date" input
const bulkTarget = ref({}); // closed date -> target date for "move all"

// Holiday presets for the coming season. Dec 24/25/31 and Jan 1 move around the
// week every year, so they're computed rather than hard-coded.
function presets() {
  const today = todayLocal();
  const y = +today.slice(0, 4);
  const season = y;
  const thanksgiving = (() => {
    const nov1 = `${season}-11-01`;
    const wd = new Date(nov1 + 'T00:00:00Z').getUTCDay();
    return addDays(nov1, ((4 - wd + 7) % 7) + 21);
  })();
  return [
    { date: thanksgiving, label: 'Thanksgiving' },
    { date: `${season}-12-24`, label: 'Christmas Eve' },
    { date: `${season}-12-25`, label: 'Christmas Day' },
    { date: `${season}-12-31`, label: "New Year's Eve" },
    { date: `${season + 1}-01-01`, label: "New Year's Day" },
  ].filter((p) => p.date >= today);
}

// Planner window: this week through two weeks past the last upcoming holiday
// closure, so knock-on load in the following week is visible.
function windowFor(overrides) {
  const today = todayLocal();
  const from = weekStart(today);
  const upcoming = overrides.filter((o) => o.status === 'closed').map((c) => c.date).filter((d) => d >= today).sort();
  const last = upcoming.at(-1);
  let to = last ? addDays(weekStart(last), 20) : addDays(from, 41);
  if (diffDays(from, to) > 118) to = addDays(from, 118);
  return { from, to };
}

async function reload() {
  await store.load();
  const w = windowFor(store.data?.overrides || []);
  if (w.from !== store.from || w.to !== store.to) await store.load(w);
}
onMounted(reload);

async function run(fn, msg) {
  error.value = '';
  try {
    const r = await fn();
    if (msg) {
      flash.value = typeof msg === 'function' ? msg(r) : msg;
      setTimeout(() => (flash.value = ''), 2500);
    }
  } catch (e) {
    error.value = e.message;
  }
}

const upcomingOverrides = computed(() => (store.data?.overrides || []).filter((o) => o.date >= (store.data?.today || '')));
const upcomingClosures = computed(() => upcomingOverrides.value.filter((o) => o.status === 'closed'));
const upcomingOpenings = computed(() => upcomingOverrides.value.filter((o) => o.status === 'open'));
const overrideSet = computed(() => new Set(upcomingOverrides.value.map((o) => o.date)));
// Hide presets already set, and ones that fall on a regular closed day anyway.
const availablePresets = computed(() =>
  presets().filter(
    (p) => !overrideSet.value.has(p.date) && !(store.data?.settings.closedWeekdays || []).includes(weekday(p.date))
  )
);
const weeklyClosedText = computed(() =>
  (store.data?.settings.closedWeekdays || [])
    .slice()
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((d) => WEEKDAYS[d] + 's')
    .join(' + ')
);

async function addPreset(p) {
  await run(() => store.setOverrides([{ ...p, status: 'closed' }]), `Closed ${fmtDay(p.date)}`);
  await reload();
}
async function addAllPresets() {
  await run(
    () => store.setOverrides(availablePresets.value.map((p) => ({ ...p, status: 'closed' }))),
    'Holiday closures added'
  );
  await reload();
}
async function addCustom() {
  const o = newOverride.value;
  if (!o.date) return;
  await run(() => store.setOverrides([{ ...o }]), `${o.status === 'open' ? 'Opened' : 'Closed'} ${fmtDay(o.date)}`);
  newOverride.value = { date: '', label: '', status: 'closed' };
  await reload();
}
async function removeOverride(date) {
  await run(() => store.removeOverride(date));
}

// Worklist grouped by the date each delivery was originally going to land on.
const groups = computed(() => {
  if (!store.data) return [];
  const map = new Map();
  for (const e of store.data.worklist) {
    if (!map.has(e.originalDate)) map.set(e.originalDate, []);
    map.get(e.originalDate).push(e);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, entries]) => ({
      date,
      label: entries[0].originalDay?.closed
        ? entries[0].originalDay.label || (entries[0].originalDay.source === 'weekly' ? 'shop closed' : 'closed')
        : '',
      entries,
      open: entries.filter((e) => e.conflict).length,
      suggestion: entries.find((e) => e.conflict)?.suggestions,
    }));
});

// Load per day across the weeks that contain a closure (plus the week after),
// after changes. This is what tells you whether moving everything to
// Wednesday the 23rd is realistic.
const loadWeeks = computed(() => {
  if (!store.data) return [];
  const starts = new Set();
  for (const c of upcomingClosures.value) {
    starts.add(weekStart(c.date));
    starts.add(addDays(weekStart(c.date), 7));
  }
  if (!starts.size) return [];
  const byDate = new Map(store.data.days.map((d) => [d.date, d]));
  return [...starts]
    .sort()
    .map((ws) => ({ ws, days: Array.from({ length: 7 }, (_, i) => byDate.get(addDays(ws, i))).filter(Boolean) }))
    .filter((w) => w.days.length);
});
const maxLoad = computed(() =>
  Math.max(store.data?.settings.capacity || 1, ...loadWeeks.value.flatMap((w) => w.days.map((d) => d.count)))
);

const pendingNotify = computed(() => (store.data?.worklist || []).filter((e) => e.change && !e.change.notified));

function message(e) {
  const first = e.name.split(' ')[0];
  if (e.change?.action === 'skip') {
    return `Hi ${first}, with the shop closed over the holidays we'll be skipping your nerine subscription delivery on ${fmtDay(e.originalDate)}. Your next one arrives as usual. Happy holidays!`;
  }
  return `Hi ${first}, with the shop closed on ${fmtDay(e.originalDate)} for the holidays, your nerine subscription delivery will arrive on ${fmtDay(e.change.newDate)} instead. Reply here if that day doesn't work. Happy holidays!`;
}
async function copy(text, what = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    flash.value = what;
    setTimeout(() => (flash.value = ''), 2000);
  } catch {
    error.value = 'Clipboard not available in this browser. Select and copy manually.';
  }
}
const copyEmails = () => copy([...new Set(pendingNotify.value.map((e) => e.email))].join(', '), 'Emails copied');
async function markAllTold() {
  if (!confirm(`Mark ${pendingNotify.value.length} changes as told to the customer?`)) return;
  for (const e of pendingNotify.value) await store.patchChange(e.change.id, { notified: true });
}

const move = (e, date) => run(() => store.setChange(e, 'move', date));
const skip = (e) => run(() => store.setChange(e, 'skip'));
const undo = (e) => run(() => store.clearChange(e));
const toggleNotified = (e) => run(() => store.patchChange(e.change.id, { notified: !e.change.notified }));

async function bulkMove(g) {
  const target = bulkTarget.value[g.date] || g.suggestion?.earlier?.date;
  if (!target) return;
  await run(() => store.bulk(g.date, 'move', target), (n) => `Moved ${n} deliveries to ${fmtDay(target)}`);
}
async function bulkSkip(g) {
  if (!confirm(`Skip all ${g.open} deliveries on ${fmtDay(g.date)}?`)) return;
  await run(() => store.bulk(g.date, 'skip'), (n) => `Skipped ${n} deliveries`);
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Holiday planner</h1>
        <p>
          Mark the days you're closed. Every subscription delivery that lands on one shows up below with suggested
          days to move it to. Check the load chart to keep any one day from getting overloaded, then let customers
          know.
        </p>
      </div>
      <span v-if="flash" class="chip ok" style="font-size: 13px; padding: 5px 12px">{{ flash }}</span>
    </div>

    <p v-if="error || store.error" class="banner alert">{{ error || store.error }}</p>

    <template v-if="store.data">
      <!-- 1. Closures -->
      <section class="card card-pad block">
        <div class="row">
          <h2>1 · open + closed days</h2>
          <span class="spacer" />
          <button v-if="availablePresets.length > 1" class="primary" @click="addAllPresets">Close all holidays below</button>
        </div>
        <div class="row">
          <span class="weekly">closed every week: <strong>{{ weeklyClosedText || 'none' }}</strong>
            <RouterLink to="/settings" class="small muted">change</RouterLink></span>
        </div>
        <div class="row">
          <span v-for="c in upcomingClosures" :key="c.date" class="closure">
            <strong>{{ fmtDay(c.date) }}</strong> {{ c.label }}
            <button class="ghost sm" title="Re-open" @click="removeOverride(c.date)">✕</button>
          </span>
          <span v-for="c in upcomingOpenings" :key="c.date" class="closure opening">
            <strong>open {{ fmtDay(c.date) }}</strong> {{ c.label }}
            <button class="ghost sm" title="Back to closed" @click="removeOverride(c.date)">✕</button>
          </span>
          <span v-if="!upcomingOverrides.length" class="muted">No holiday closures or extra open days set yet.</span>
        </div>
        <div class="row">
          <span v-if="availablePresets.length" class="muted small">Quick add:</span>
          <button v-for="p in availablePresets" :key="p.date" class="sm" @click="addPreset(p)">
            + {{ p.label }} <span class="muted">({{ fmtDay(p.date) }})</span>
          </button>
          <span class="spacer" />
          <select v-model="newOverride.status">
            <option value="closed">close</option>
            <option value="open">open (extra day)</option>
          </select>
          <input v-model="newOverride.date" type="date" />
          <input v-model="newOverride.label" placeholder="Label (e.g. Staff vacation)" style="width: 200px" />
          <button class="sm" :disabled="!newOverride.date" @click="addCustom">Add</button>
        </div>
      </section>

      <!-- 2. Worklist -->
      <section class="block">
        <div class="row" style="margin-bottom: 10px">
          <h2>2 · Deliveries to reschedule</h2>
          <span class="chip" :class="store.data.summary.conflicts ? 'alert' : 'ok'">
            {{ store.data.summary.conflicts ? `${store.data.summary.conflicts} need a decision` : 'All sorted' }}
          </span>
          <span v-if="store.data.summary.changes" class="chip grey">{{ store.data.summary.changes }} planned</span>
          <span class="spacer" />
          <span class="muted small">{{ fmtDay(store.from) }} – {{ fmtDay(store.to) }}</span>
        </div>

        <div v-if="store.data.staleDays > 3" class="banner warn">
          Order data is {{ store.data.staleDays }} days old (through {{ fmtDay(store.data.asOf) }}).
          <RouterLink to="/import">Import a fresh export</RouterLink> before contacting customers so new or cancelled
          subscriptions are reflected.
        </div>

        <div v-if="!groups.length" class="card empty">
          {{ upcomingClosures.length ? 'No subscription deliveries fall on your closed days. Nothing to move.' : 'Add closed days above to see which deliveries are affected.' }}
        </div>

        <div v-for="g in groups" :key="g.date" class="card group">
          <div class="group-head">
            <div>
              <h3>{{ fmtDay(g.date) }} <span v-if="g.label" class="muted">· {{ g.label }}</span></h3>
              <span class="small muted">{{ g.entries.length }} deliveries originally scheduled</span>
            </div>
            <div v-if="g.open > 1" class="row bulk">
              <span class="small">Move all {{ g.open }} to</span>
              <input
                type="date"
                :value="bulkTarget[g.date] || g.suggestion?.earlier?.date || ''"
                @input="bulkTarget[g.date] = $event.target.value"
              />
              <button class="primary sm" @click="bulkMove(g)">Move all</button>
              <button class="sm" @click="bulkSkip(g)">Skip all</button>
            </div>
          </div>
          <table class="data">
            <tbody>
              <tr v-for="e in g.entries" :key="e.key" :class="{ resolved: !e.conflict }">
                <td style="width: 26%">
                  <div style="font-weight: 500">{{ e.name }}</div>
                  <div class="small muted">
                    <span v-if="e.plan.style" class="chip" :class="e.plan.style">{{ e.plan.style }}</span>
                    {{ money(e.plan.price) }} · {{ cadenceLabel[e.cadence] }}
                  </div>
                </td>
                <td style="width: 18%">
                  <span v-if="e.conflict === 'closed'" class="chip alert">on a closed day</span>
                  <span v-else-if="e.conflict === 'off-day'" class="chip warn">not a delivery day</span>
                  <span v-else-if="e.change?.action === 'skip'" class="chip grey">skipping</span>
                  <span v-else-if="e.change" class="chip ok">→ {{ fmtDay(e.change.newDate) }}</span>
                  <div class="small muted" style="margin-top: 3px">
                    {{ e.source === 'order' ? `already charged · #${e.orderId}` : `charges ~${fmtDay(e.chargeDate)}` }}
                  </div>
                </td>
                <td>
                  <div class="row actions">
                    <template v-if="e.conflict || e.change">
                      <button
                        v-if="e.suggestions?.earlier"
                        class="sm"
                        :class="{ on: e.change?.newDate === e.suggestions.earlier.date }"
                        @click="move(e, e.suggestions.earlier.date)"
                      >
                        ← {{ fmtDay(e.suggestions.earlier.date) }}
                        <span class="load">{{ e.suggestions.earlier.load ?? '?' }}</span>
                      </button>
                      <button
                        v-if="e.suggestions?.later"
                        class="sm"
                        :class="{ on: e.change?.newDate === e.suggestions.later.date }"
                        @click="move(e, e.suggestions.later.date)"
                      >
                        {{ fmtDay(e.suggestions.later.date) }} →
                        <span class="load">{{ e.suggestions.later.load ?? '?' }}</span>
                      </button>
                      <input
                        type="date"
                        class="sm-date"
                        :value="pickDate[e.key] || ''"
                        @change="(pickDate[e.key] = $event.target.value) && move(e, $event.target.value)"
                        title="Pick another date"
                      />
                      <button class="sm" :class="{ on: e.change?.action === 'skip' }" @click="skip(e)">Skip</button>
                      <button v-if="e.change" class="ghost sm" @click="undo(e)">Undo</button>
                    </template>
                  </div>
                </td>
                <td style="width: 150px; text-align: right">
                  <template v-if="e.change">
                    <label class="told small">
                      <input type="checkbox" :checked="e.change.notified" @change="toggleNotified(e)" /> customer told
                    </label>
                    <button class="ghost sm" title="Copy a message to send" @click="copy(message(e), 'Message copied')">Copy message</button>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="store.data.orphanedChanges.length" class="banner warn" style="margin-top: 12px">
          {{ store.data.orphanedChanges.length }} earlier change(s) no longer match a projected delivery. The
          subscriber's rhythm changed after a new import or an edit:
          <span v-for="c in store.data.orphanedChanges" :key="c.id">{{ c.email }} ({{ fmtDay(c.original_date) }}) </span>
        </div>
      </section>

      <!-- 3. Load -->
      <section v-if="loadWeeks.length" class="card card-pad block">
        <h2>3 · Load around the holidays</h2>
        <p class="muted small" style="margin: 4px 0 14px">
          Subscription deliveries per day after your changes. The line marks capacity ({{ store.data.settings.capacity }}),
          which you can change in <RouterLink to="/settings">Settings</RouterLink>. One-off orders aren't counted yet.
        </p>
        <div class="weeks">
          <div v-for="w in loadWeeks" :key="w.ws" class="week">
            <div class="small muted">Week of {{ fmtDay(w.ws) }}</div>
            <div class="bars">
              <div
                v-if="store.data.settings.capacity"
                class="cap"
                :style="{ bottom: `${(store.data.settings.capacity / maxLoad) * 85}%` }"
              />
              <div v-for="d in w.days" :key="d.date" class="bar-col" :title="`${fmtDay(d.date)}: ${d.count}`">
                <div class="bar-n">{{ d.count || '' }}</div>
                <div
                  class="bar"
                  :class="{ closed: d.closed?.source === 'exception', over: d.overCapacity, off: !d.isDeliveryDay }"
                  :style="{ height: `${(d.count / maxLoad) * 85}%` }"
                />
              </div>
            </div>
            <div class="labels">
              <div v-for="d in w.days" :key="d.date" class="bar-l" :class="{ closedt: d.closed?.source === 'exception', weeklyt: d.closed?.source === 'weekly', opent: d.openException }">
                {{ WD_SHORT[d.weekday] }} {{ +d.date.slice(8) }}
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 4. Notify -->
      <section v-if="store.data.summary.changes" class="card card-pad block">
        <div class="row">
          <h2>4 · Let customers know</h2>
          <span class="chip" :class="pendingNotify.length ? 'warn' : 'ok'">
            {{ pendingNotify.length ? `${pendingNotify.length} not told yet` : 'Everyone told' }}
          </span>
        </div>
        <p class="muted small" style="margin: 6px 0 12px">
          This planner doesn't email anyone or change billing in Squarespace. Use the contact sheet or the per-row "Copy
          message" to reach out, then tick "customer told".
        </p>
        <div class="row">
          <a class="btn" :href="downloadUrl(`/schedule/changes.csv?from=${store.from}&to=${store.to}`)">Download contact sheet (CSV)</a>
          <button :disabled="!pendingNotify.length" @click="copyEmails">Copy emails of customers not told yet</button>
          <button :disabled="!pendingNotify.length" class="ghost" @click="markAllTold">Mark all as told</button>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.block { margin-bottom: 22px; display: grid; gap: 12px; }
.closure { display: inline-flex; align-items: center; gap: 6px; padding: 3px 3px 3px 10px; background: var(--alert-soft); color: var(--alert); font-size: 13px; }
.group { margin-bottom: 12px; overflow: hidden; }
.group-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 16px; border-bottom: 1px solid var(--line); background: var(--paper); flex-wrap: wrap; }
.bulk input { padding: 4px 8px; font-size: 13px; }
tr.resolved td { background: transparent; }
.actions { gap: 6px; }
.actions button.on { background: var(--ink); color: #fff; border-color: var(--ink); }
.actions button.on .load { color: rgba(255, 255, 255, 0.7); }
.load { font-size: 11px; color: var(--ink-3); padding-left: 2px; }
.load::before { content: '· '; }
.sm-date { padding: 3px 6px; font-size: 12px; width: 130px; }
.told { display: inline-flex; gap: 4px; align-items: center; cursor: pointer; }

.weeks { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 24px; }
.week { display: grid; gap: 8px; }
.bars { position: relative; height: 130px; display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; align-items: end; border-bottom: 1px solid var(--line-2); }
.labels { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
.cap { position: absolute; left: 0; right: 0; border-top: 1px dashed var(--ink-3); pointer-events: none; }
.bar-col { position: relative; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; }
.bar { width: 100%; background: var(--ink); min-height: 1px; }
.bar.off { background: rgba(0,0,0,.25); }
.bar.over { background: var(--warn); }
.bar.closed { background: var(--alert); }
.bar-n { font-size: 12px; font-weight: 500; color: var(--ink-2); }
.bar-l { font-size: 11px; color: var(--ink-3); white-space: nowrap; text-align: center; }
.bar-l.closedt { color: var(--alert); font-weight: 500; }
.bar-l.weeklyt { text-decoration: line-through; }
.bar-l.opent { color: var(--ink); font-weight: 500; }
.closure.opening { background: var(--ink); color: #fff; }
.closure.opening button { color: rgba(255, 255, 255, 0.7); }
.weekly { font-size: 13px; color: var(--ink-2); display: inline-flex; gap: 8px; align-items: baseline; }
</style>
