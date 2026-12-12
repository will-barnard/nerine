<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../api';
import { fmtDay } from '../dates';
import Wordmark from '../components/Wordmark.vue';

// Paper fallback for the orders board, same two-to-a-page layout as the
// subscription tickets, for days the shop still wants something to clip to a
// bucket. The board stays the source of truth.
const route = useRoute();
const orders = ref([]);
const error = ref('');
const date = route.params.date;
const METHOD = { pickup: 'pickup', delivery: 'delivery', shipping: 'ship', digital: 'gift card' };

onMounted(async () => {
  try {
    orders.value = (await api.get(`/orders?from=${date}&to=${date}`)).orders.filter((o) => o.job_status !== 'done');
  } catch (e) {
    error.value = e.message;
  }
});
const n = computed(() => orders.value.length);
const fieldLabel = (k) => k.split('|').pop();
</script>

<template>
  <div class="print-page">
    <div class="toolbar no-print">
      <RouterLink :to="`/orders?day=${date}`">← orders</RouterLink>
      <span><strong>{{ fmtDay(date) }}</strong> · {{ n }} open web orders</span>
      <button class="primary" :disabled="!n" onclick="window.print()">print</button>
    </div>
    <p v-if="error" class="banner alert">{{ error }}</p>
    <p v-if="!error && !n" class="empty">no open web orders on {{ fmtDay(date) }}.</p>

    <div class="tickets">
      <article v-for="(o, i) in orders" :key="o.order_id" class="ticket">
        <header>
          <span class="brand"><Wordmark :size="24" /></span>
          <span class="kind">{{ METHOD[o.fulfillment_method] }} · {{ i + 1 }}/{{ n }}</span>
        </header>
        <div class="date">{{ fmtDay(date) }} · order #{{ o.order_id }}</div>
        <ul class="items">
          <li v-for="(it, j) in o.items" :key="j">
            <span class="big">{{ it.qty }}× {{ it.name }}</span><span v-if="it.variant"> · {{ it.variant }}</span>
            <div v-for="(v, k) in it.fields || {}" :key="k" class="keep card-msg">{{ fieldLabel(k) }}: {{ v }}</div>
          </li>
        </ul>
        <div v-if="o.recipient" class="addr keep">
          {{ o.recipient.name }} · {{ o.recipient.phone }}<br />
          {{ o.recipient.address1 }}<template v-if="o.recipient.address2">, {{ o.recipient.address2 }}</template><br />
          {{ o.recipient.city }} {{ o.recipient.zip }}
        </div>
        <div v-else class="addr keep">{{ o.customer_name }} · {{ o.customer_phone }}</div>
        <div v-if="o.order_note" class="notes keep">{{ o.order_note }}</div>
        <div v-if="o.staff_notes" class="notes keep">staff: {{ o.staff_notes }}</div>
        <footer>
          <span>made by ________</span>
          <span>☐ {{ o.fulfillment_method === 'delivery' ? 'delivered' : o.fulfillment_method === 'pickup' ? 'picked up' : 'sent' }}</span>
        </footer>
      </article>
    </div>
  </div>
</template>

<style scoped>
.print-page { padding: 24px; }
.toolbar { display: flex; gap: 18px; align-items: center; margin-bottom: 20px; }
.tickets { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.ticket { border: 1px solid #000; padding: 18px; display: grid; gap: 10px; break-inside: avoid; background: #fff; min-height: 46vh; align-content: start; }
.ticket header { display: flex; justify-content: space-between; align-items: center; }
.kind, .date { font-size: 12px; }
.items { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; }
.big { font-size: 18px; }
.card-msg { font-size: 13px; padding-left: 10px; border-left: 2px solid #000; margin-top: 4px; }
.addr { font-size: 14px; }
.notes { font-size: 12px; }
.ticket footer { margin-top: auto; display: flex; justify-content: space-between; font-size: 12px; padding-top: 10px; border-top: 1px solid #000; }
@media print {
  .print-page { padding: 0; }
  .tickets { gap: 0.25in; }
  .ticket { min-height: 4.9in; }
}
</style>
