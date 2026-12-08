<script setup>
import { computed, onMounted, ref } from 'vue';
import { useSchedule } from '../stores/schedule';
import { WD_SHORT, WEEKDAYS, addDays, fmtDay, fmtShort, money, todayLocal, weekStart } from '../dates';

const store = useSchedule();
const selected = ref(null);

onMounted(() => store.load());

const weeks = computed(() => {
  if (!store.data) return [];
  const out = [];
  const days = store.data.days;
  // Pad the first week back to Monday so columns line up.
  const lead = (new Date(days[0].date + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const cells = [...Array(lead).fill(null), ...days];
  for (let i = 0; i < cells.length; i += 7) out.push(cells.slice(i, i + 7));
  return out;
});

const selectedDay = computed(() => store.data?.days.find((d) => d.date === selected.value) || null);

function shift(weeksBy) {
  store.load({ from: addDays(store.from, weeksBy * 7), to: addDays(store.to, weeksBy * 7) });
}
function thisWeek() {
  const from = weekStart(todayLocal());
  store.load({ from, to: addDays(from, 6 * 7 - 1) });
}

const today = computed(() => store.data?.today);
const weekTotal = (week) => week.filter(Boolean).reduce((s, d) => s + d.count, 0);
const movedIn = (e) => e.change?.action === 'move';

// --- open / closed days ---
const error = ref('');
const dayLabel = ref('');
const closedWeekdays = computed(() => store.data?.settings.closedWeekdays || []);
async function toggleWeekday(wd) {
  const cur = closedWeekdays.value;
  const next = cur.includes(wd) ? cur.filter((d) => d !== wd) : [...cur, wd];
  if (next.length === 7) return;
  await guard(() => store.setClosedWeekdays(next));
}
async function setDay(status) {
  const d = selectedDay.value;
  await guard(() => store.setOverrides([{ date: d.date, status, label: dayLabel.value }]));
  dayLabel.value = '';
}
async function resetDay() {
  await guard(() => store.removeOverride(selectedDay.value.date));
}
async function guard(fn) {
  error.value = '';
  try {
    await fn();
  } catch (e) {
    error.value = e.message;
  }
}
function closedText(day) {
  if (!day.closed) return '';
  if (day.closed.source === 'weekly') return 'shop closed';
  return day.closed.label || 'closed';
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Delivery schedule</h1>
        <p>
          Subscription deliveries projected from each subscriber's billing rhythm, with any holiday changes applied.
          Click a day to see who's on it and print job tickets.
        </p>
      </div>
      <div class="row no-print">
        <button @click="shift(-6)">← Earlier</button>
        <button @click="thisWeek">This week</button>
        <button @click="shift(6)">Later →</button>
      </div>
    </div>

    <p v-if="store.error" class="banner alert">{{ store.error }}</p>

    <template v-if="store.data">
      <div v-if="store.data.summary.conflicts" class="banner alert">
        {{ store.data.summary.conflicts }} deliveries in this window land on a closed or non-delivery day.
        <RouterLink to="/holidays">Sort them out in the holiday planner →</RouterLink>
      </div>

      <p v-if="error" class="banner alert">{{ error }}</p>
      <div class="shopdays row">
        <span class="small muted">shop open</span>
        <div class="seg">
          <button
            v-for="d in [1, 2, 3, 4, 5, 6, 0]"
            :key="d"
            class="sm"
            :class="{ on: !closedWeekdays.includes(d) }"
            :title="closedWeekdays.includes(d) ? `closed every ${WEEKDAYS[d]}. click to open` : `open every ${WEEKDAYS[d]}. click to close`"
            @click="toggleWeekday(d)"
          >
            {{ WD_SHORT[d] }}
          </button>
        </div>
        <span class="small muted">click a date to close it for a holiday, or open a normally closed day as a one-off.</span>
      </div>

      <div class="legend row small muted">
        <span><i class="sw weekly" /> shop closed</span>
        <span><i class="sw closed" /> holiday closure</span>
        <span><i class="sw open-ex" /> extra open day</span>
        <span><i class="sw off" /> not a usual delivery day</span>
        <span><i class="sw over" /> over capacity ({{ store.data.settings.capacity }}/day)</span>
        <span><span class="chip vase">vase</span> <span class="chip wrapped">wrapped</span></span>
        <span>↪ moved here</span>
      </div>

      <div class="cal card">
        <div class="cal-head">
          <div v-for="d in [1, 2, 3, 4, 5, 6, 0]" :key="d">{{ WD_SHORT[d] }}</div>
          <div class="wk">Week</div>
        </div>
        <div v-for="(week, wi) in weeks" :key="wi" class="cal-row">
          <template v-for="(day, di) in week" :key="day ? day.date : `pad${wi}-${di}`">
            <div v-if="!day" class="cell pad" />
            <button
              v-else
              class="cell"
              :class="{
                closed: day.closed?.source === 'exception',
                weekly: day.closed?.source === 'weekly',
                'open-ex': day.openException,
                off: !day.isDeliveryDay && !day.closed,
                over: day.overCapacity,
                past: day.date < today,
                today: day.date === today,
                sel: day.date === selected,
              }"
              @click="selected = day.date"
            >
              <div class="cell-top">
                <span><span class="dn">{{ +day.date.slice(8) }}</span><span v-if="day.date.slice(8) === '01' || (wi === 0 && di === week.findIndex(Boolean))" class="mo"> {{ fmtShort(day.date).split(' ')[0] }}</span></span>
                <span v-if="day.count" class="cnt">{{ day.count }}</span>
              </div>
              <div v-if="day.closed" class="closed-label" :class="{ quiet: day.closed.source === 'weekly' }">{{ closedText(day) }}</div>
              <div v-if="day.openException" class="open-label">open{{ day.openException.label ? ` · ${day.openException.label}` : '' }}</div>
              <div class="names">
                <div v-for="e in day.entries.slice(0, 6)" :key="e.key" class="nm keep" :class="[e.plan.style, { conflict: e.conflict }]">
                  <span v-if="movedIn(e)">↪ </span>{{ e.name.split(' ')[0] }}
                </div>
                <div v-if="day.entries.length > 6" class="muted small">+{{ day.entries.length - 6 }} more</div>
                <div v-for="e in day.skipped" :key="'s' + e.key" class="nm keep skipped">{{ e.name.split(' ')[0] }}</div>
              </div>
            </button>
          </template>
          <template v-if="week.length < 7">
            <div v-for="n in 7 - week.length" :key="'tail' + n" class="cell pad" />
          </template>
          <div class="wk-total">{{ weekTotal(week) }}</div>
        </div>
      </div>
    </template>

    <div v-if="selectedDay" class="scrim" @click.self="selected = null">
      <aside class="drawer card">
        <button class="ghost close" @click="selected = null">✕</button>
        <h2>{{ fmtDay(selectedDay.date) }}</h2>
        <p class="muted" style="margin-top: -8px">
          {{ selectedDay.count }} deliveries · {{ money(selectedDay.revenue) }}
          <span v-if="selectedDay.closed" class="chip" :class="selectedDay.closed.source === 'weekly' ? 'grey' : 'alert'">{{ closedText(selectedDay) }}</span>
          <span v-if="selectedDay.openException" class="chip ok">extra open day</span>
        </p>
        <div class="dayctl">
          <template v-if="selectedDay.closed?.source === 'exception' || selectedDay.openException">
            <span class="small muted">
              {{ selectedDay.openException ? `normally closed, opened for this date.` : `normally open, closed for this date.` }}
            </span>
            <button class="sm" @click="resetDay">back to normal</button>
          </template>
          <template v-else-if="selectedDay.closed">
            <span class="small muted">the shop is closed every {{ WEEKDAYS[selectedDay.weekday] }}.</span>
            <input v-model="dayLabel" class="sm-in" placeholder="reason (optional)" />
            <button class="sm" @click="setDay('open')">open this day</button>
          </template>
          <template v-else>
            <input v-model="dayLabel" class="sm-in" placeholder="reason, e.g. christmas eve" />
            <button class="sm" @click="setDay('closed')">close this day</button>
          </template>
        </div>
        <div class="row">
          <RouterLink class="btn primary" :to="`/print/${selectedDay.date}`" target="_blank">Print job tickets</RouterLink>
          <RouterLink v-if="selectedDay.closed" class="btn" to="/holidays">Reschedule…</RouterLink>
        </div>
        <div v-for="e in selectedDay.entries" :key="e.key" class="entry">
          <div class="row">
            <strong class="keep">{{ e.name }}</strong>
            <span v-if="e.plan.style" class="chip" :class="e.plan.style">{{ e.plan.style }}</span>
            <span>{{ money(e.plan.price) }}</span>
            <span class="spacer" />
            <span v-if="e.source === 'order'" class="chip ok" title="Already charged in Squarespace">order #{{ e.orderId }}</span>
            <span v-else class="chip grey" title="Projected from their billing cycle">projected</span>
          </div>
          <div class="small muted keep">
            {{ e.address.line1 }}<template v-if="e.address.line2">, {{ e.address.line2 }}</template>, {{ e.address.city }} · {{ e.phone }}
          </div>
          <div v-if="movedIn(e)" class="small">↪ moved from {{ fmtDay(e.originalDate) }}</div>
          <div v-if="e.notes" class="small note keep">{{ e.notes }}</div>
        </div>
        <div v-for="e in selectedDay.skipped" :key="'s' + e.key" class="entry skipped">
          <strong class="keep">{{ e.name }}</strong> <span class="chip grey">skipped</span>
        </div>
        <p v-if="!selectedDay.entries.length && !selectedDay.skipped.length" class="muted">No subscription deliveries.</p>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.legend { gap: 16px; margin-bottom: 10px; }
.sw { display: inline-block; width: 12px; height: 12px; vertical-align: -2px; border: 1px solid var(--line-2); }
.sw.closed { background: repeating-linear-gradient(135deg, var(--alert-soft) 0 4px, #fff 4px 8px); }
.sw.weekly { background: repeating-linear-gradient(135deg, var(--fill-2) 0 4px, #fff 4px 8px); }
.sw.open-ex { background: var(--card); border: 1.5px solid var(--ink); }
.sw.off { background: var(--fill); }
.sw.over { background: var(--warn-soft); border-color: var(--warn); }

.cal { overflow: hidden; }
.cal-head, .cal-row { display: grid; grid-template-columns: repeat(7, 1fr) 54px; }
.cal-head > div { padding: 8px 10px; font: 12px var(--sans); color: var(--ink-3); border-bottom: 1px solid var(--line-2); }
.cal-head .wk { text-align: center; }
.cell {
  all: unset; box-sizing: border-box; min-height: 118px; padding: 8px; border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line); cursor: pointer; display: flex; flex-direction: column; gap: 4px; background: var(--card);
}
.cell:hover { background: var(--fill); }
.cell.pad { background: var(--paper); cursor: default; }
.cell.off { background: var(--paper); }
.cell.closed { background: repeating-linear-gradient(135deg, var(--alert-soft) 0 6px, var(--card) 6px 14px); }
.cell.weekly { background: repeating-linear-gradient(135deg, var(--fill) 0 6px, var(--paper) 6px 14px); }
.cell.open-ex { box-shadow: inset 0 0 0 1.5px var(--ink); }
.cell.over { box-shadow: inset 0 0 0 2px var(--warn); }
.cell.past { opacity: 0.55; }
.cell.today .dn::before { content: '● '; font-size: 9px; vertical-align: 2px; }
.cell.sel { box-shadow: inset 0 0 0 2px var(--ink); }
.cell-top { display: flex; justify-content: space-between; align-items: center; }
.dn { font-weight: 500; font-size: 13px; }
.mo { font-weight: 500; color: var(--ink-3); margin-left: 4px; }
.cnt { font: 300 20px/1 var(--display); color: var(--ink); }
.closed-label { font-size: 11px; font-weight: 500; color: var(--alert); }
.closed-label.quiet { color: var(--ink-3); font-weight: 400; }
.open-label { font-size: 11px; font-weight: 500; }
.shopdays { margin-bottom: 12px; }
.dayctl { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 10px 0; border-top: 1px solid var(--line); }
.sm-in { padding: 3px 8px; font-size: 12px; width: 180px; }
.names { display: grid; gap: 2px; }
.nm { font-size: 11.5px; padding: 0 6px; border: 1px solid var(--line-2); background: transparent; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nm.vase { background: transparent; }
.nm.wrapped { border-color: transparent; }
.nm.wrapped { background: var(--fill-2); }
.nm.conflict { background: var(--alert); border-color: var(--alert); color: #fff; }
.nm.skipped { background: none; border-color: transparent; color: var(--ink-3); text-decoration: line-through; }
.wk-total { display: grid; place-items: center; font: 300 18px var(--display); color: var(--ink-2); border-bottom: 1px solid var(--line); background: var(--paper); }

.scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.2); z-index: 20; display: flex; justify-content: flex-end; }
.drawer { width: min(520px, 100%); height: 100%; overflow-y: auto; background: var(--paper); border: 0; border-left: 1px solid var(--line-2); padding: 28px; display: grid; gap: 14px; align-content: start; position: relative; }
.close { position: absolute; top: 14px; right: 14px; }
.entry { padding: 12px 0; border-top: 1px solid var(--line); display: grid; gap: 4px; }
.entry.skipped { color: var(--ink-3); }
.note { background: var(--fill-2); padding: 4px 8px; }
</style>
