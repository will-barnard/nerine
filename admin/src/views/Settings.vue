<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../api';
import { useSession } from '../stores/session';
import { WEEKDAYS } from '../dates';

const session = useSession();
const error = ref('');
const flash = ref('');
const deliveryDays = ref([]);
const closedDays = ref([]);
const capacity = ref(12);
const productNames = ref('');
const users = ref([]);
const newUser = ref({ name: '', email: '', password: '', role: 'staff' });
const pw = ref({ current: '', password: '' });

function ok(msg) {
  flash.value = msg;
  setTimeout(() => (flash.value = ''), 2000);
}

async function load() {
  const { settings } = await api.get('/settings');
  deliveryDays.value = settings.delivery_weekdays || [];
  closedDays.value = settings.closed_weekdays || [];
  capacity.value = settings.daily_capacity ?? 12;
  productNames.value = (settings.subscription_product_names || []).join('\n');
  if (session.isAdmin) users.value = (await api.get('/users')).users;
}
onMounted(() => load().catch((e) => (error.value = e.message)));

async function saveSettings() {
  error.value = '';
  try {
    await api.put('/settings', {
      delivery_weekdays: [...deliveryDays.value].sort(),
      closed_weekdays: [...closedDays.value].sort(),
      daily_capacity: Number(capacity.value),
      subscription_product_names: productNames.value.split('\n').map((s) => s.trim()).filter(Boolean),
    });
    ok('Settings saved');
  } catch (e) {
    error.value = e.message;
  }
}
function toggleDay(i) {
  deliveryDays.value = deliveryDays.value.includes(i) ? deliveryDays.value.filter((d) => d !== i) : [...deliveryDays.value, i];
}
function toggleClosed(i) {
  closedDays.value = closedDays.value.includes(i) ? closedDays.value.filter((d) => d !== i) : [...closedDays.value, i];
}

async function addUser() {
  error.value = '';
  try {
    await api.post('/users', newUser.value);
    newUser.value = { name: '', email: '', password: '', role: 'staff' };
    users.value = (await api.get('/users')).users;
    ok('Account created. Give them the password in person.');
  } catch (e) {
    error.value = e.message;
  }
}
async function removeUser(u) {
  if (!confirm(`Remove ${u.email}? They'll be signed out immediately.`)) return;
  try {
    await api.del(`/users/${u.id}`);
    users.value = (await api.get('/users')).users;
  } catch (e) {
    error.value = e.message;
  }
}
async function changePassword() {
  error.value = '';
  try {
    await api.put('/me/password', pw.value);
    pw.value = { current: '', password: '' };
    ok('Password changed');
  } catch (e) {
    error.value = e.message;
  }
}
</script>

<template>
  <div class="page" style="max-width: 860px">
    <div class="page-head">
      <h1>Settings</h1>
      <span v-if="flash" class="chip ok">{{ flash }}</span>
    </div>
    <p v-if="error" class="banner alert">{{ error }}</p>

    <section class="card card-pad block">
      <h2>Deliveries</h2>
      <div class="field-row">
        <div class="label">shop closed every</div>
        <div class="row">
          <button
            v-for="i in [1, 2, 3, 4, 5, 6, 0]"
            :key="i"
            class="sm"
            :class="{ dayon: closedDays.includes(i) }"
            @click="toggleClosed(i)"
          >
            {{ WEEKDAYS[i].slice(0, 3) }}
          </button>
        </div>
        <div class="muted small">
          nothing is scheduled on these days. any single date can be opened or closed as an exception from the schedule.
        </div>
      </div>
      <div class="field-row">
        <div class="label">Usual delivery days</div>
        <div class="row">
          <button
            v-for="i in [1, 2, 3, 4, 5, 6, 0]"
            :key="i"
            class="sm"
            :class="{ dayon: deliveryDays.includes(i) }"
            @click="toggleDay(i)"
          >
            {{ WEEKDAYS[i].slice(0, 3) }}
          </button>
        </div>
        <div class="muted small">Deliveries on other days get flagged unless you moved them there on purpose.</div>
      </div>
      <label class="field">
        Comfortable subscription deliveries per day
        <input v-model="capacity" type="number" min="0" style="width: 100px" />
      </label>
      <label class="field">
        Subscription product name(s) in Squarespace, one per line
        <textarea v-model="productNames" rows="2" style="max-width: 360px" />
      </label>
      <div><button class="primary" @click="saveSettings">Save</button></div>
    </section>

    <section class="card card-pad block">
      <h2>online checkout</h2>
      <p class="muted" style="margin: 0">pickup locations, delivery zones and fees, shipping, and how far ahead people can order.</p>
      <div><RouterLink class="btn" to="/settings/checkout">checkout settings →</RouterLink></div>
    </section>

    <section v-if="session.isAdmin" class="card card-pad block">
      <h2>Staff accounts</h2>
      <table class="data">
        <tbody>
          <tr v-for="u in users" :key="u.id">
            <td>{{ u.name || '—' }}</td>
            <td>{{ u.email }}</td>
            <td><span class="chip" :class="u.role === 'admin' ? 'ok' : 'grey'">{{ u.role }}</span></td>
            <td style="text-align: right">
              <button v-if="u.id !== session.user.id" class="ghost sm danger" @click="removeUser(u)">Remove</button>
            </td>
          </tr>
        </tbody>
      </table>
      <div class="row">
        <input v-model="newUser.name" placeholder="Name" />
        <input v-model="newUser.email" placeholder="Email" type="email" />
        <input v-model="newUser.password" placeholder="Initial password (10+ chars)" type="text" autocomplete="off" />
        <select v-model="newUser.role">
          <option value="staff">staff</option>
          <option value="admin">admin</option>
        </select>
        <button @click="addUser">Add</button>
      </div>
    </section>

    <section class="card card-pad block">
      <h2>Your password</h2>
      <div class="row">
        <input v-model="pw.current" type="password" placeholder="Current password" autocomplete="current-password" />
        <input v-model="pw.password" type="password" placeholder="New password (10+ chars)" autocomplete="new-password" />
        <button @click="changePassword">Change</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.block { display: grid; gap: 14px; margin-bottom: 18px; }
.field-row { display: grid; gap: 6px; }
.label { font-size: 12px; font-weight: 500; color: var(--ink-2); }
button.dayon { background: var(--ink); color: #fff; border-color: var(--ink); }
</style>
