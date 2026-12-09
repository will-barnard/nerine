<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../api';

// Inquiries from the new storefront's contact form. Until cutover the live
// Squarespace form still emails the shop directly; these only arrive from the
// new site.
const messages = ref([]);
const error = ref('');
const open = ref(null);

async function load() {
  try {
    messages.value = (await api.get('/messages')).messages;
  } catch (e) {
    error.value = e.message;
  }
}
onMounted(load);

async function toggle(m) {
  open.value = open.value === m.id ? null : m.id;
  if (!m.read_at && open.value === m.id) {
    await api.patch(`/messages/${m.id}`, { read: true });
    m.read_at = new Date().toISOString();
  }
}
async function markUnread(m) {
  await api.patch(`/messages/${m.id}`, { read: false });
  m.read_at = null;
}
const when = (ts) => new Date(ts).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Chicago' });
// Field keys are "<field>|<input label>"; show the input label.
const label = (k) => k.split('|').pop(); // older keys were "<field>|<input>"
</script>

<template>
  <div class="page" style="max-width: 900px">
    <div class="page-head">
      <div>
        <h1>messages</h1>
        <p>inquiries sent through the contact form on the new site.</p>
      </div>
    </div>
    <p v-if="error" class="banner alert">{{ error }}</p>
    <div class="card">
      <table class="data">
        <tbody>
          <template v-for="m in messages" :key="m.id">
            <tr class="clickable" :class="{ unread: !m.read_at }" @click="toggle(m)">
              <td style="width: 14px">{{ m.read_at ? '' : '●' }}</td>
              <td><strong>{{ m.name || m.email }}</strong><div class="small muted">{{ m.email }}</div></td>
              <td class="small">{{ m.fields.occasion || m.fields['occasion|occasion'] || '' }}</td>
              <td class="small muted" style="text-align: right">{{ when(m.created_at) }}</td>
            </tr>
            <tr v-if="open === m.id">
              <td />
              <td colspan="3">
                <dl class="fields">
                  <template v-for="(v, k) in m.fields" :key="k">
                    <template v-if="v !== '' && v !== false">
                      <dt>{{ label(k) }}</dt>
                      <dd>{{ v === true ? 'yes' : v }}</dd>
                    </template>
                  </template>
                </dl>
                <div class="row">
                  <a class="btn" :href="`mailto:${m.email}`">reply by email</a>
                  <button class="ghost sm" @click.stop="markUnread(m)">mark unread</button>
                </div>
              </td>
            </tr>
          </template>
          <tr v-if="!messages.length"><td colspan="4" class="empty">no messages yet.</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
tr.unread td { font-weight: 500; }
.fields { display: grid; grid-template-columns: 160px 1fr; gap: 6px 14px; margin: 4px 0 14px; }
dt { color: var(--ink-3); }
dd { margin: 0; white-space: pre-wrap; }
</style>
