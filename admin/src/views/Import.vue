<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../api';
import { fmtDay } from '../dates';

const imports = ref([]);
const totals = ref(null);
const busy = ref(false);
const error = ref('');
const result = ref(null);
const dragging = ref(false);

async function load() {
  const r = await api.get('/imports');
  imports.value = r.imports;
  totals.value = r.totals;
}
onMounted(() => load().catch((e) => (error.value = e.message)));

async function upload(file) {
  if (!file) return;
  error.value = '';
  result.value = null;
  busy.value = true;
  try {
    const r = await api.uploadCsv(file);
    result.value = r.import;
    await load();
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
function onDrop(ev) {
  dragging.value = false;
  upload(ev.dataTransfer.files[0]);
}
const when = (ts) => (ts ? new Date(ts).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Chicago' }) : '—');
</script>

<template>
  <div class="page" style="max-width: 900px">
    <div class="page-head">
      <div>
        <h1>Import orders</h1>
        <p>
          In Squarespace go to <strong>Commerce → Orders → Download CSV</strong> and choose all orders, then drop the file
          here. Re-importing is safe: orders already here are updated, not duplicated. Do this before planning
          or contacting customers so the subscription list is current.
        </p>
      </div>
    </div>

    <label
      class="drop card"
      :class="{ dragging, busy }"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <input type="file" accept=".csv,text/csv" hidden @change="upload($event.target.files[0])" />
      <span v-if="busy">Importing…</span>
      <span v-else><strong>Drop the orders CSV here</strong> or click to choose a file</span>
    </label>

    <p v-if="error" class="banner alert" style="margin-top: 14px">{{ error }}</p>
    <p v-if="result" class="banner ok" style="margin-top: 14px">
      Imported {{ result.order_count }} orders ({{ result.new_orders }} new). Data runs through
      {{ when(result.data_as_of) }}.
      <RouterLink to="/subscriptions">View subscriptions →</RouterLink>
    </p>

    <h2 style="margin: 30px 0 10px">History</h2>
    <p v-if="totals" class="muted small">{{ totals.orders }} orders stored.</p>
    <div class="card">
      <table class="data">
        <thead>
          <tr><th>Imported</th><th>File</th><th>Orders</th><th>New</th><th>Data through</th><th>By</th></tr>
        </thead>
        <tbody>
          <tr v-for="i in imports" :key="i.id">
            <td>{{ when(i.imported_at) }}</td>
            <td class="small">{{ i.filename || '—' }}</td>
            <td>{{ i.order_count }}</td>
            <td>{{ i.new_orders }}</td>
            <td>{{ when(i.data_as_of) }}</td>
            <td class="small muted">{{ i.imported_by_name || i.imported_by_email || 'command line' }}</td>
          </tr>
          <tr v-if="!imports.length"><td colspan="6" class="empty">No imports yet.</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.drop { display: grid; place-items: center; height: 170px; border: 2px dashed var(--line-2); cursor: pointer; color: var(--ink-2); box-shadow: none; }
.drop.dragging { border-color: var(--sage); background: var(--sage-soft); }
.drop.busy { opacity: 0.6; pointer-events: none; }
</style>
