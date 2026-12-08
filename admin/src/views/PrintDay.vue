<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../api';
import { fmtDay, money, cadenceLabel } from '../dates';

// Printable job tickets — one per delivery, two to a page — matching the
// shop's current paper workflow where staff claim printed orders as jobs.
const route = useRoute();
const day = ref(null);
const error = ref('');

onMounted(async () => {
  try {
    const d = route.params.date;
    const s = await api.get(`/schedule?from=${d}&to=${d}`);
    day.value = s.days[0];
  } catch (e) {
    error.value = e.message;
  }
});

const entries = computed(() => day.value?.entries || []);
</script>

<template>
  <div class="print-page">
    <div class="toolbar no-print">
      <RouterLink to="/schedule">← Schedule</RouterLink>
      <span v-if="day"><strong>{{ fmtDay(day.date) }}</strong> · {{ entries.length }} subscription tickets</span>
      <button class="primary" :disabled="!entries.length" onclick="window.print()">Print</button>
    </div>
    <p v-if="error" class="banner alert">{{ error }}</p>
    <p v-if="day && !entries.length" class="empty">No subscription deliveries on {{ fmtDay(day.date) }}.</p>

    <div class="tickets">
      <article v-for="(e, i) in entries" :key="e.key" class="ticket">
        <header>
          <span class="brand">nerine</span>
          <span class="kind">subscription · {{ i + 1 }}/{{ entries.length }}</span>
        </header>
        <div class="date">{{ fmtDay(day.date) }}</div>
        <h2>{{ e.name }}</h2>
        <div class="plan">
          <span class="big">{{ e.plan.style || 'arrangement' }}</span>
          <span class="big">{{ money(e.plan.price) }}</span>
          <span>{{ cadenceLabel[e.cadence] }}</span>
        </div>
        <div class="addr">
          {{ e.address.line1 }}<template v-if="e.address.line2">, {{ e.address.line2 }}</template><br />
          {{ e.address.city }} {{ e.address.zip }}<br />
          {{ e.phone }}
        </div>
        <div v-if="e.change?.action === 'move'" class="flag">Holiday change: moved from {{ fmtDay(e.originalDate) }}</div>
        <div v-if="e.notes" class="notes">{{ e.notes }}</div>
        <div class="ref">{{ e.source === 'order' ? `Order #${e.orderId}` : `Projected from billing cycle · ${e.email}` }}</div>
        <footer>
          <span>Made by ________</span>
          <span>☐ Delivered</span>
        </footer>
      </article>
    </div>
  </div>
</template>

<style scoped>
.print-page { padding: 20px; background: #fff; min-height: 100vh; }
.toolbar { display: flex; gap: 16px; align-items: center; justify-content: space-between; max-width: 820px; margin: 0 auto 20px; }
.tickets { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; max-width: 820px; margin: 0 auto; }
.ticket { border: 1.5px solid var(--ink); border-radius: 6px; padding: 18px; display: grid; gap: 10px; break-inside: avoid; page-break-inside: avoid; min-height: 4.6in; align-content: start; }
header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid var(--line-2); padding-bottom: 8px; }
.brand { font: 600 26px/1 var(--serif); }
.kind { font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; }
.date { font-weight: 600; font-size: 15px; }
h2 { font-size: 30px; line-height: 1.05; }
.plan { display: flex; gap: 12px; align-items: baseline; }
.big { font: 600 20px var(--sans); text-transform: uppercase; letter-spacing: 0.03em; }
.addr { font-size: 14px; line-height: 1.5; }
.flag { border: 1.5px dashed var(--ink); padding: 5px 8px; font-weight: 600; font-size: 13px; }
.notes { background: #f2f2f2; padding: 6px 8px; font-size: 13px; }
.ref { font-size: 11px; color: var(--ink-3); margin-top: auto; }
footer { display: flex; justify-content: space-between; font-size: 13px; border-top: 1px solid var(--line-2); padding-top: 10px; }
@media print {
  .print-page { padding: 0; }
  .tickets { gap: 0.3in; }
  @page { margin: 0.4in; }
}
</style>
