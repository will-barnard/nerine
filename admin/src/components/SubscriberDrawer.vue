<script setup>
import { ref, watch, onMounted, onUnmounted } from 'vue';
import { api } from '../api';
import { WEEKDAYS, fmtDay, fmtLong, money, cadenceLabel } from '../dates';

const props = defineProps({ email: { type: String, required: true } });
const emit = defineEmits(['close', 'changed']);

const sub = ref(null);
const changes = ref([]);
const error = ref('');
const saving = ref(false);
const saved = ref(false);
const form = ref({ cadence: '', delivery_weekday: '', status: '', notes: '' });

const SOURCE_TEXT = {
  inferred: 'from order history',
  guessed: 'guess: not enough history',
  manual: 'set by staff',
  variant: 'from the plan they picked',
  history: 'from past delivery days',
  default: 'assumed: no pattern found',
};

async function load() {
  error.value = '';
  try {
    const r = await api.get(`/subscriptions/${encodeURIComponent(props.email)}`);
    sub.value = r.subscriber;
    changes.value = r.changes;
    const s = r.subscriber;
    form.value = {
      cadence: s.cadence.source === 'manual' ? s.cadence.kind : '',
      delivery_weekday: s.weekday.source === 'manual' ? String(s.weekday.value) : '',
      status: s.status.source === 'manual' ? s.status.value : '',
      notes: s.notes,
    };
  } catch (e) {
    error.value = e.message;
  }
}

async function save() {
  saving.value = true;
  error.value = '';
  try {
    await api.put(`/subscriptions/${encodeURIComponent(props.email)}/override`, {
      cadence: form.value.cadence || null,
      delivery_weekday: form.value.delivery_weekday === '' ? null : Number(form.value.delivery_weekday),
      status: form.value.status || null,
      notes: form.value.notes,
    });
    await load();
    saved.value = true;
    setTimeout(() => (saved.value = false), 1800);
    emit('changed');
  } catch (e) {
    error.value = e.message;
  } finally {
    saving.value = false;
  }
}

const onKey = (e) => e.key === 'Escape' && emit('close');
onMounted(() => {
  load();
  window.addEventListener('keydown', onKey);
});
onUnmounted(() => window.removeEventListener('keydown', onKey));
watch(() => props.email, load);
</script>

<template>
  <div class="scrim" @click.self="emit('close')">
    <aside class="drawer card">
      <button class="ghost close" @click="emit('close')" aria-label="Close">✕</button>
      <p v-if="error" class="banner alert">{{ error }}</p>
      <template v-if="sub">
        <h2>{{ sub.name }}</h2>
        <div class="contact">
          <a :href="`mailto:${sub.email}`">{{ sub.email }}</a>
          <a v-if="sub.phone" :href="`tel:${sub.phone}`">{{ sub.phone }}</a>
          <span class="muted">
            {{ sub.address.line1 }}<template v-if="sub.address.line2">, {{ sub.address.line2 }}</template>,
            {{ sub.address.city }} {{ sub.address.zip }}
          </span>
        </div>

        <div class="facts">
          <div>
            <div class="k">Plan</div>
            <div class="v">
              <span v-if="sub.plan.style" class="chip" :class="sub.plan.style">{{ sub.plan.style }}</span>
              {{ money(sub.plan.price) }}
            </div>
            <div class="s">{{ sub.plan.variant || 'no variant' }}</div>
          </div>
          <div>
            <div class="k">Cadence</div>
            <div class="v">{{ cadenceLabel[sub.cadence.kind] }}</div>
            <div class="s" :class="{ warnt: sub.cadence.source === 'guessed' }">{{ SOURCE_TEXT[sub.cadence.source] }}</div>
          </div>
          <div>
            <div class="k">Delivers</div>
            <div class="v">{{ WEEKDAYS[sub.weekday.value] }}</div>
            <div class="s" :class="{ warnt: sub.weekday.source === 'default' }">{{ SOURCE_TEXT[sub.weekday.source] }}</div>
          </div>
          <div>
            <div class="k">Status</div>
            <div class="v cap">{{ sub.status.value }}</div>
            <div class="s">{{ sub.status.source === 'manual' ? `set by staff (history says ${sub.status.inferred})` : 'from order history' }}</div>
          </div>
          <div>
            <div class="k">Subscribed since</div>
            <div class="v">{{ fmtLong(sub.firstCharge) }}</div>
          </div>
          <div>
            <div class="k">Lifetime</div>
            <div class="v">{{ money(sub.lifetimeValue) }}</div>
            <div class="s">{{ sub.chargeCount }} orders<template v-if="sub.refundedCount">, {{ sub.refundedCount }} refunded</template></div>
          </div>
        </div>

        <section>
          <h3>Correct the details</h3>
          <p class="muted small">
            Leave a field on "From history" to keep using what the orders show. These changes only affect this planner.
            They don't change anything in Squarespace.
          </p>
          <div class="form">
            <label class="field">
              Cadence
              <select v-model="form.cadence">
                <option value="">From history</option>
                <option v-for="(l, k) in cadenceLabel" :key="k" :value="k">{{ l }}</option>
              </select>
            </label>
            <label class="field">
              Delivery day
              <select v-model="form.delivery_weekday">
                <option value="">From history</option>
                <option v-for="(d, i) in WEEKDAYS" :key="i" :value="String(i)">{{ d }}</option>
              </select>
            </label>
            <label class="field">
              Status
              <select v-model="form.status">
                <option value="">From history</option>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </label>
          </div>
          <label class="field" style="margin-top: 10px">
            Notes (gate codes, preferences, "away until Jan"…)
            <textarea v-model="form.notes" rows="3" />
          </label>
          <div class="row" style="margin-top: 10px">
            <button class="primary" :disabled="saving" @click="save">Save</button>
            <span v-if="saved" class="chip ok">Saved</span>
          </div>
        </section>

        <section v-if="changes.length">
          <h3>Planned changes</h3>
          <ul class="changes">
            <li v-for="c in changes" :key="c.id">
              {{ fmtDay(c.original_date) }} →
              <strong>{{ c.action === 'skip' ? 'skipped' : fmtDay(c.new_date) }}</strong>
              <span class="chip" :class="c.notified ? 'ok' : 'warn'">{{ c.notified ? 'told' : 'not told yet' }}</span>
            </li>
          </ul>
        </section>

        <section>
          <h3>Order history</h3>
          <table class="data">
            <thead>
              <tr><th>Charged</th><th>Order</th><th>Plan</th><th>Amount</th><th>Fulfilled</th></tr>
            </thead>
            <tbody>
              <tr v-for="c in [...sub.charges].reverse()" :key="c.orderId">
                <td>{{ fmtDay(c.date) }}</td>
                <td class="muted">#{{ c.orderId }}</td>
                <td class="small">{{ c.variant }}</td>
                <td>
                  {{ money(c.price) }}
                  <span v-if="c.financialStatus === 'refunded'" class="chip alert">refunded</span>
                </td>
                <td>
                  <span v-if="c.fulfilledDate">{{ fmtDay(c.fulfilledDate) }}</span>
                  <span v-else class="chip" :class="c.fulfillmentStatus === 'cancelled' ? 'alert' : 'warn'">{{ c.fulfillmentStatus || '—' }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      </template>
    </aside>
  </div>
</template>

<style scoped>
.scrim { position: fixed; inset: 0; background: rgba(31, 29, 26, 0.25); z-index: 20; display: flex; justify-content: flex-end; }
.drawer { width: min(640px, 100%); height: 100%; overflow-y: auto; border-radius: 0; padding: 28px 28px 40px; position: relative; display: grid; gap: 20px; align-content: start; }
.close { position: absolute; top: 14px; right: 14px; }
.contact { display: grid; gap: 2px; margin-top: -12px; font-size: 13px; }
.facts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; padding: 16px; background: var(--paper); border-radius: 8px; }
.k { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-3); font-weight: 600; }
.v { font-weight: 500; margin-top: 2px; }
.cap { text-transform: capitalize; }
.s { font-size: 11.5px; color: var(--ink-3); }
.s.warnt { color: var(--warn); }
section { display: grid; gap: 6px; }
section h3 { margin-bottom: 2px; }
.form { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.changes { margin: 0; padding-left: 18px; display: grid; gap: 4px; }
table.data td, table.data th { padding: 7px 8px; }
</style>
