<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import { addDays, fmtDay, todayLocal } from '../dates';
import { useSession } from '../stores/session';

// The orders board replaces the paper tickets. One day at a time, orders in
// lanes by where the job is: new → claimed → made → ready (pickup) / out
// (delivery) → done. Clicking a card's next step moves it along and claims it
// for whoever clicked, so "who's making this" is never a guess.
const route = useRoute();
const router = useRouter();
const session = useSession();

const day = ref(route.query.day || todayLocal());
const orders = ref([]);
const error = ref('');
const open = ref(null);
const loading = ref(false);

const LANES = [
  { key: 'new', label: 'new' },
  { key: 'claimed', label: 'claimed' },
  { key: 'made', label: 'made' },
  { key: 'ready', label: 'ready / out', also: ['out'] },
  { key: 'done', label: 'done' },
];
const METHOD = { pickup: 'pickup', delivery: 'delivery', shipping: 'ship', digital: 'gift card' };

async function load() {
  loading.value = true;
  try {
    orders.value = (await api.get(`/orders?from=${day.value}&to=${day.value}`)).orders;
    error.value = '';
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}
watch(day, (d) => {
  router.replace({ query: { day: d } });
  load();
});
// Orders arrive while the shop is working; poll rather than make staff reload.
let timer;
onMounted(() => {
  load();
  timer = setInterval(load, 60000);
});
onUnmounted(() => clearInterval(timer));

const lanes = computed(() =>
  LANES.map((l) => ({ ...l, orders: orders.value.filter((o) => o.job_status === l.key || l.also?.includes(o.job_status)) }))
);
const counts = computed(() => ({
  total: orders.value.length,
  open: orders.value.filter((o) => o.job_status !== 'done').length,
  delivery: orders.value.filter((o) => o.fulfillment_method === 'delivery').length,
  pickup: orders.value.filter((o) => o.fulfillment_method === 'pickup').length,
}));

function nextStep(o) {
  switch (o.job_status) {
    case 'new': return { to: 'claimed', label: 'claim' };
    case 'claimed': return { to: 'made', label: 'made it' };
    case 'made':
      if (o.fulfillment_method === 'delivery') return { to: 'out', label: 'out for delivery' };
      if (o.fulfillment_method === 'pickup') return { to: 'ready', label: 'ready for pickup' };
      return { to: 'done', label: o.fulfillment_method === 'shipping' ? 'shipped' : 'done' };
    case 'ready': return { to: 'done', label: 'picked up' };
    case 'out': return { to: 'done', label: 'delivered' };
    default: return null;
  }
}
const PREV = { claimed: 'new', made: 'claimed', ready: 'made', out: 'made', done: 'made' };

async function patch(o, body) {
  try {
    const { order } = await api.patch(`/orders/${o.order_id}`, body);
    Object.assign(o, order);
  } catch (e) {
    error.value = e.message;
  }
}
const move = (o, to) => patch(o, { job_status: to });
const saveNotes = (o) => patch(o, { staff_notes: o.staff_notes });
async function moveDate(o, d) {
  if (!d) return;
  await patch(o, { fulfillment_date: d });
  load();
}

const recipientLine = (r) => (r ? [r.address1, r.address2, `${r.city} ${r.zip}`].filter(Boolean).join(', ') : '');
const created = (ts) => new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }).toLowerCase();
const fieldLabel = (k) => k.split('|').pop();
</script>

<template>
  <div class="page board-page">
    <div class="page-head">
      <div>
        <h1>orders</h1>
        <p>web orders by the day they go out. claim one, make it, send it, done.</p>
      </div>
      <div class="row">
        <button class="sm" @click="day = addDays(day, -1)">←</button>
        <input v-model="day" type="date" />
        <button class="sm" @click="day = addDays(day, 1)">→</button>
        <button class="ghost sm" :disabled="day === todayLocal()" @click="day = todayLocal()">today</button>
        <RouterLink class="btn" :to="`/print-orders/${day}`">print tickets</RouterLink>
      </div>
    </div>

    <p v-if="error" class="banner alert">{{ error }}</p>

    <div class="stats">
      <div class="stat"><div class="label">{{ fmtDay(day) }}</div><div class="value">{{ counts.total }}</div><div class="sub">orders</div></div>
      <div class="stat"><div class="label">still to do</div><div class="value">{{ counts.open }}</div></div>
      <div class="stat"><div class="label">deliveries</div><div class="value">{{ counts.delivery }}</div></div>
      <div class="stat"><div class="label">pickups</div><div class="value">{{ counts.pickup }}</div></div>
    </div>

    <div class="lanes">
      <section v-for="l in lanes" :key="l.key" class="lane">
        <h3>{{ l.label }} <span class="muted">{{ l.orders.length }}</span></h3>
        <article v-for="o in l.orders" :key="o.order_id" class="ticket card" :class="{ mine: o.claimed_by === session.user?.id }">
          <header class="row" @click="open = open === o.order_id ? null : o.order_id">
            <strong>#{{ o.order_id }}</strong>
            <span class="chip" :class="o.fulfillment_method === 'delivery' ? 'wrapped' : 'vase'">{{ METHOD[o.fulfillment_method] || o.fulfillment_method }}</span>
            <span class="spacer" />
            <span v-if="o.claimed_by_name" class="small muted keep">{{ o.claimed_by_name }}</span>
          </header>
          <ul class="items">
            <li v-for="(it, i) in o.items" :key="i">
              <span class="qty">{{ it.qty }}×</span> {{ it.name }}<span v-if="it.variant" class="muted"> · {{ it.variant }}</span>
              <div v-for="(v, k) in it.fields || {}" :key="k" class="field-line keep"><span class="muted">{{ fieldLabel(k) }}:</span> {{ v }}</div>
            </li>
          </ul>
          <div class="who keep">
            <template v-if="o.fulfillment_method === 'delivery' && o.recipient">
              to {{ o.recipient.name }} · {{ recipientLine(o.recipient) }}
            </template>
            <template v-else>{{ o.customer_name }}</template>
          </div>
          <div v-if="o.order_note" class="note keep">“{{ o.order_note }}”</div>

          <div v-if="open === o.order_id" class="detail">
            <dl>
              <dt>customer</dt><dd class="keep">{{ o.customer_name }} · {{ o.email }}<template v-if="o.customer_phone"> · {{ o.customer_phone }}</template></dd>
              <template v-if="o.recipient">
                <dt>recipient</dt><dd class="keep">{{ o.recipient.name }} · {{ o.recipient.phone }}<br />{{ recipientLine(o.recipient) }}</dd>
              </template>
              <template v-if="o.pickup_location"><dt>pickup at</dt><dd>{{ o.pickup_location }}</dd></template>
              <dt>placed</dt><dd>{{ created(o.created_at) }} · ${{ Number(o.total).toFixed(2) }}</dd>
            </dl>
            <label class="field">
              staff notes
              <textarea v-model="o.staff_notes" rows="2" @change="saveNotes(o)" />
            </label>
            <label v-if="o.fulfillment_date" class="field">
              move to another day
              <input type="date" :value="o.fulfillment_date" @change="moveDate(o, $event.target.value)" />
            </label>
          </div>

          <footer class="row">
            <button v-if="nextStep(o)" class="sm primary" @click="move(o, nextStep(o).to)">{{ nextStep(o).label }}</button>
            <button v-if="PREV[o.job_status]" class="sm ghost" title="undo the last step" @click="move(o, PREV[o.job_status])">back</button>
            <span class="spacer" />
            <button class="sm ghost" @click="open = open === o.order_id ? null : o.order_id">{{ open === o.order_id ? 'less' : 'more' }}</button>
          </footer>
        </article>
        <p v-if="!l.orders.length" class="lane-empty">—</p>
      </section>
    </div>
    <p v-if="!loading && !orders.length" class="empty">no web orders for {{ fmtDay(day) }}.</p>
  </div>
</template>

<style scoped>
.board-page { max-width: none; }
.lanes { display: grid; grid-template-columns: repeat(5, minmax(220px, 1fr)); gap: 14px; align-items: start; overflow-x: auto; }
.lane h3 { font-size: 15px; padding-bottom: 8px; border-bottom: 1px solid var(--line-2); margin-bottom: 10px; }
.lane-empty { color: var(--ink-3); margin: 6px 0; }
.ticket { padding: 12px 12px 10px; margin-bottom: 10px; display: grid; gap: 8px; }
.ticket.mine { border-color: var(--ink); }
.ticket header { cursor: pointer; gap: 8px; }
.items { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.qty { font-variant-numeric: tabular-nums; }
.field-line { font-size: 12px; padding-left: 18px; }
.who { font-size: 12px; color: var(--ink-2); }
.note { font-size: 12px; }
.detail { display: grid; gap: 10px; border-top: 1px solid var(--line); padding-top: 8px; }
.detail dl { display: grid; grid-template-columns: 70px 1fr; gap: 4px 8px; margin: 0; font-size: 12px; }
.detail dt { color: var(--ink-3); }
.detail dd { margin: 0; }
.detail textarea { width: 100%; }
footer { gap: 6px; }
</style>
