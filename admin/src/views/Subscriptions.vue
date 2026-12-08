<script setup>
import { ref, computed, onMounted } from 'vue';
import { api, downloadUrl } from '../api';
import { WEEKDAYS, WD_SHORT, addDays, weekday, diffDays, fmtDay, fmtShort, money, cadenceLabel } from '../dates';
import SubscriberDrawer from '../components/SubscriberDrawer.vue';

const data = ref(null);
const error = ref('');
const q = ref('');
const statusFilter = ref('active');
const cadenceFilter = ref('');
const view = ref('table');
const sortKey = ref('nextDelivery');
const sortDir = ref(1);
const openEmail = ref(null);

async function load() {
  try {
    data.value = await api.get('/subscriptions');
  } catch (e) {
    error.value = e.message;
  }
}
onMounted(load);

const nextWeekdayAfter = (iso, wd) => addDays(iso, ((wd - weekday(iso) + 7) % 7) || 7);

const rows = computed(() => {
  if (!data.value) return [];
  const term = q.value.trim().toLowerCase();
  return data.value.subscribers
    .map((s) => ({ ...s, nextDelivery: s.nextCharge ? nextWeekdayAfter(s.nextCharge, s.weekday.value) : null }))
    .filter((s) => {
      if (statusFilter.value === 'active' && s.status.value !== 'active') return false;
      if (statusFilter.value === 'inactive' && s.status.value === 'active') return false;
      if (cadenceFilter.value && s.cadence.kind !== cadenceFilter.value) return false;
      if (term && !`${s.name} ${s.email} ${s.address.line1} ${s.phone}`.toLowerCase().includes(term)) return false;
      return true;
    })
    .sort((a, b) => {
      const k = sortKey.value;
      const va = k === 'price' ? a.plan.price : k === 'weekday' ? (a.weekday.value + 6) % 7 : a[k];
      const vb = k === 'price' ? b.plan.price : k === 'weekday' ? (b.weekday.value + 6) % 7 : b[k];
      if (va === vb) return a.name.localeCompare(b.name);
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      return (va < vb ? -1 : 1) * sortDir.value;
    });
});

// Active subscribers grouped by their delivery weekday, Monday-first.
const byDay = computed(() => {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const active = rows.value.filter((s) => s.status.value === 'active');
  return order
    .map((wd) => ({ wd, subs: active.filter((s) => s.weekday.value === wd) }))
    .filter((g) => g.subs.length || [4, 5, 6, 0].includes(g.wd));
});

function sortBy(k) {
  if (sortKey.value === k) sortDir.value *= -1;
  else {
    sortKey.value = k;
    sortDir.value = 1;
  }
}
const arrow = (k) => (sortKey.value === k ? (sortDir.value > 0 ? '↑' : '↓') : '');

const statusChip = (s) =>
  ({ active: 'ok', lapsed: 'grey', paused: 'warn', cancelled: 'alert' })[s.status.value] || 'grey';
const staleDays = computed(() => (data.value ? diffDays(data.value.asOf, data.value.today) : 0));
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Subscriptions</h1>
        <p>
          Squarespace bills each subscription as its own order, so cadence, delivery day and status are worked out
          from order history. Anything marked <span class="chip warn">check</span> is a guess. Open the subscriber to confirm it.
        </p>
      </div>
      <div class="row">
        <a class="btn" :href="downloadUrl('/subscriptions/export.csv')">Export CSV</a>
        <RouterLink to="/holidays" class="btn primary">Holiday planner →</RouterLink>
      </div>
    </div>

    <p v-if="error" class="banner alert">{{ error }}</p>

    <template v-if="data">
      <div v-if="!data.subscribers.length" class="card empty">
        No subscription orders yet. <RouterLink to="/import">Import a Squarespace orders export</RouterLink> to get started.
      </div>

      <template v-else>
        <div v-if="staleDays > 3" class="banner warn">
          Order data runs through {{ fmtDay(data.asOf) }}, which is {{ staleDays }} days ago. Subscriptions charged since then
          are projected, not confirmed. <RouterLink to="/import">Import a fresh export</RouterLink>
        </div>

        <div class="stats">
          <div class="card stat">
            <div class="label">Active</div>
            <div class="value">{{ data.stats.active }}</div>
            <div class="sub">of {{ data.stats.total }} ever subscribed</div>
          </div>
          <div class="card stat">
            <div class="label">Weekly</div>
            <div class="value">{{ data.stats.byCadence.weekly }}</div>
          </div>
          <div class="card stat">
            <div class="label">Every 2 weeks</div>
            <div class="value">{{ data.stats.byCadence.biweekly }}</div>
          </div>
          <div class="card stat">
            <div class="label">Monthly</div>
            <div class="value">{{ data.stats.byCadence.monthly }}</div>
          </div>
          <div class="card stat">
            <div class="label">Per week</div>
            <div class="value">{{ money(data.stats.weeklyRevenue) }}</div>
            <div class="sub">avg subscription revenue, pre-tax</div>
          </div>
          <div class="card stat" v-if="data.stats.needsReview">
            <div class="label">To check</div>
            <div class="value" style="color: var(--warn)">{{ data.stats.needsReview }}</div>
            <div class="sub">cadence is a guess</div>
          </div>
        </div>

        <div class="row" style="margin-bottom: 14px">
          <div class="seg">
            <button :class="{ on: statusFilter === 'active' }" @click="statusFilter = 'active'">Active</button>
            <button :class="{ on: statusFilter === 'inactive' }" @click="statusFilter = 'inactive'">Lapsed / ended</button>
            <button :class="{ on: statusFilter === 'all' }" @click="statusFilter = 'all'">All</button>
          </div>
          <select v-model="cadenceFilter">
            <option value="">any cadence</option>
            <option v-for="(l, k) in cadenceLabel" :key="k" :value="k">{{ l }}</option>
          </select>
          <input v-model="q" placeholder="Search name, email, address…" style="width: 260px" />
          <span class="spacer" />
          <div class="seg">
            <button :class="{ on: view === 'table' }" @click="view = 'table'">List</button>
            <button :class="{ on: view === 'days' }" @click="view = 'days'">By delivery day</button>
          </div>
        </div>

        <div v-if="view === 'table'" class="card" style="overflow-x: auto">
          <table class="data">
            <thead>
              <tr>
                <th @click="sortBy('name')" style="cursor: pointer">Subscriber {{ arrow('name') }}</th>
                <th @click="sortBy('price')" style="cursor: pointer">Plan {{ arrow('price') }}</th>
                <th>Cadence</th>
                <th @click="sortBy('weekday')" style="cursor: pointer">Delivers {{ arrow('weekday') }}</th>
                <th @click="sortBy('lastCharge')" style="cursor: pointer">Last charge {{ arrow('lastCharge') }}</th>
                <th @click="sortBy('nextDelivery')" style="cursor: pointer">Next delivery {{ arrow('nextDelivery') }}</th>
                <th @click="sortBy('chargeCount')" style="cursor: pointer">Orders {{ arrow('chargeCount') }}</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="s in rows" :key="s.email" class="clickable" @click="openEmail = s.email">
                <td>
                  <div style="font-weight: 500">{{ s.name }}</div>
                  <div class="muted small">{{ s.email }}</div>
                </td>
                <td>
                  <span v-if="s.plan.style" class="chip" :class="s.plan.style">{{ s.plan.style }}</span>
                  {{ money(s.plan.price) }}
                </td>
                <td>
                  {{ cadenceLabel[s.cadence.kind] }}
                  <span v-if="s.cadence.source === 'guessed'" class="chip warn" title="Not enough history to be sure">check</span>
                  <span v-if="s.cadence.source === 'manual'" class="chip grey" title="Set by staff">set</span>
                </td>
                <td>
                  {{ WEEKDAYS[s.weekday.value] }}
                  <span v-if="s.weekday.source === 'default'" class="chip warn" title="No day in the plan and no clear pattern; assumed Thursday">assumed</span>
                </td>
                <td>{{ fmtShort(s.lastCharge) }}</td>
                <td>{{ s.nextDelivery ? fmtDay(s.nextDelivery) : '—' }}</td>
                <td>{{ s.chargeCount }}</td>
                <td><span class="chip" :class="statusChip(s)">{{ s.status.value }}</span></td>
              </tr>
              <tr v-if="!rows.length">
                <td colspan="8" class="empty">No subscribers match.</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-else class="days">
          <div v-for="g in byDay" :key="g.wd" class="card day-col">
            <div class="day-head">
              <h3>{{ WEEKDAYS[g.wd] }}</h3>
              <span class="muted small">{{ g.subs.length }} active</span>
            </div>
            <button v-for="s in g.subs" :key="s.email" class="sub-pill" @click="openEmail = s.email">
              <span class="nm keep">{{ s.name }}</span>
              <span class="meta">
                <span v-if="s.plan.style" class="chip" :class="s.plan.style">{{ s.plan.style }}</span>
                {{ money(s.plan.price) }} · {{ WD_SHORT[g.wd] }} {{ s.cadence.kind === 'weekly' ? 'every week' : s.cadence.kind === 'biweekly' ? 'every 2 wks' : 'monthly' }}
              </span>
            </button>
            <div v-if="!g.subs.length" class="muted small" style="padding: 8px 2px">Nobody</div>
          </div>
        </div>
      </template>
    </template>

    <SubscriberDrawer v-if="openEmail" :email="openEmail" @close="openEmail = null" @changed="load" />
  </div>
</template>

<style scoped>
.days { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; align-items: start; }
.day-col { padding: 14px; display: grid; gap: 6px; }
.day-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px; }
.sub-pill { display: grid; gap: 3px; text-align: left; justify-items: start; padding: 8px 10px; white-space: normal; }
.sub-pill .nm { font-weight: 500; }
.sub-pill .meta { font-size: 12px; color: var(--ink-2); display: flex; gap: 6px; align-items: center; }
</style>
