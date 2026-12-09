<script setup>
import { computed, reactive, ref } from 'vue';

// Squarespace form blocks (the contact / inquiry form), rebuilt from the
// form's own definition, follow-up questions included: picking an occasion
// reveals that occasion's date / venue / budget / address questions, exactly
// as on Squarespace. Submissions go to /api/contact, which stores them for
// petal hq → messages.
//
// Not yet: file uploads ("moodboard or inspo photos") need file storage
// (brew-bucket) wired to the backend, so those fields ask people to email
// photos instead of silently dropping them. Squarespace also ran a captcha;
// here it's a honeypot field + rate limit.

const props = defineProps({ block: { type: Object, required: true } });
const SHOP_EMAIL = 'hello@nerinefloral.com';

// Older snapshots (and forms without the embedded definition) only have the
// rendered inputs. Convert them to the same field shape.
function fromLegacy(fields = []) {
  return fields.map((f, i) => {
    const inputs = f.inputs || [];
    const id = `legacy-${i}`;
    if (inputs.length > 1 && inputs.every((x) => x.tag === 'input' && x.type === 'text')) return { id, type: 'name', title: f.title, required: f.required };
    if (inputs.some((x) => x.type === 'email')) return { id, type: 'email', title: f.title, required: f.required, mailingList: inputs.some((x) => x.type === 'checkbox') };
    const x = inputs[0] || {};
    if (x.tag === 'select') return { id, type: 'select', title: f.title, required: f.required, options: (x.options || []).slice(1) };
    return { id, type: x.tag === 'textarea' ? 'textarea' : 'text', title: x.label || f.title, required: f.required };
  });
}

const schema = computed(() =>
  props.block.schema || { fields: fromLegacy(props.block.fields), submit: props.block.submit, success: '<p>Thank you!</p>' }
);

const values = reactive({});
const honeypot = ref('');
const state = ref('idle'); // idle | sending | sent | error
const error = ref('');

function init(fields) {
  for (const f of fields) {
    if (f.type === 'name') values[f.id] = { first: '', last: '' };
    else if (f.type === 'address') values[f.id] = { line1: '', line2: '', city: '', state: '', zip: '' };
    else if (f.type === 'email') values[f.id] = { email: '', optIn: false };
    else if (f.type === 'checkbox') values[f.id] = false;
    else values[f.id] = '';
    if (f.followUps) init(f.followUps);
  }
}
init(schema.value.fields);

// Top-level fields plus the follow-ups whose condition matches their parent's answer.
const visible = computed(() => {
  const out = [];
  for (const f of schema.value.fields) {
    out.push(f);
    for (const q of f.followUps || []) if (q.when === values[f.id]) out.push(q);
  }
  return out;
});

const empty = (f) => {
  const v = values[f.id];
  if (f.type === 'name') return !v.first.trim() || !v.last.trim();
  if (f.type === 'email') return !v.email.trim();
  if (f.type === 'address') return !v.line1.trim() || !v.city.trim();
  if (f.type === 'checkbox') return !v;
  if (f.type === 'file') return false;
  return !String(v).trim();
};

// Flatten to human-readable keys for storage ("first name", "email", "venue"…).
function payload() {
  const out = {};
  for (const f of visible.value) {
    const v = values[f.id];
    const t = (f.title || '').toLowerCase();
    if (f.type === 'name') {
      out['first name'] = v.first;
      out['last name'] = v.last;
    } else if (f.type === 'email') {
      out.email = v.email;
      if (f.mailingList) out['sign up for news and updates'] = v.optIn;
    } else if (f.type === 'address') {
      out[t] = [v.line1, v.line2, v.city, v.state, v.zip].filter(Boolean).join(', ');
    } else if (f.type !== 'file') {
      out[t] = v;
    }
  }
  return out;
}

async function submit() {
  error.value = '';
  const missing = visible.value.find((f) => f.required && empty(f));
  if (missing) {
    error.value = `${(missing.title || 'this field').toLowerCase()} is required.`;
    return;
  }
  state.value = 'sending';
  try {
    const res = await fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ form: schema.value.name || 'contact', page: location.pathname, values: payload(), website: honeypot.value }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'something went wrong. please try again.');
    state.value = 'sent';
  } catch (e) {
    state.value = 'error';
    error.value = e.message;
  }
}
</script>

<template>
  <div v-if="state === 'sent'" class="rte thanks" v-html="schema.success || '<p>thank you!</p>'" />
  <form v-else class="form" novalidate @submit.prevent="submit">
    <div v-for="f in visible" :key="f.id" class="field" :class="{ follow: f.when }">
      <!-- name: first + last side by side -->
      <template v-if="f.type === 'name'">
        <span class="label">{{ f.title }}</span>
        <div class="split">
          <label class="sub"><span class="small">first name<span v-if="f.required" class="req">(required)</span></span><input v-model="values[f.id].first" class="input" autocomplete="given-name" /></label>
          <label class="sub"><span class="small">last name<span v-if="f.required" class="req">(required)</span></span><input v-model="values[f.id].last" class="input" autocomplete="family-name" /></label>
        </div>
      </template>

      <template v-else-if="f.type === 'email'">
        <label class="sub">
          <span class="label">{{ f.title }}<span v-if="f.required" class="req">(required)</span></span>
          <input v-model="values[f.id].email" type="email" class="input" autocomplete="email" />
        </label>
        <label v-if="f.mailingList" class="check"><input v-model="values[f.id].optIn" type="checkbox" /> <span>sign up for news and updates</span></label>
      </template>

      <template v-else-if="f.type === 'address'">
        <span class="label">{{ f.title }}<span v-if="f.required" class="req">(required)</span></span>
        <div class="addr">
          <input v-model="values[f.id].line1" class="input wide" placeholder="address line 1" autocomplete="address-line1" />
          <input v-model="values[f.id].line2" class="input wide" placeholder="address line 2" autocomplete="address-line2" />
          <input v-model="values[f.id].city" class="input" placeholder="city" autocomplete="address-level2" />
          <input v-model="values[f.id].state" class="input" placeholder="state" autocomplete="address-level1" />
          <input v-model="values[f.id].zip" class="input" placeholder="zip code" autocomplete="postal-code" />
        </div>
      </template>

      <template v-else-if="f.type === 'file'">
        <span class="label">{{ f.title }}</span>
        <span class="desc">after you submit, email photos to <a :href="`mailto:${SHOP_EMAIL}`">{{ SHOP_EMAIL }}</a> and we'll add them to your inquiry.</span>
      </template>

      <template v-else-if="f.type === 'checkbox'">
        <label class="check"><input v-model="values[f.id]" type="checkbox" /> <span>{{ f.title }}</span></label>
      </template>

      <template v-else>
        <label class="sub">
          <span class="label">{{ f.title }}<span v-if="f.required" class="req">(required)</span></span>
          <span v-if="f.description" class="desc">{{ f.description }}</span>
          <select v-if="f.type === 'select'" v-model="values[f.id]" class="input">
            <option value="">{{ (f.placeholder || 'select an option').toLowerCase() }}</option>
            <option v-for="o in f.options" :key="o" :value="o">{{ o }}</option>
          </select>
          <textarea v-else-if="f.type === 'textarea'" v-model="values[f.id]" class="input" :placeholder="f.placeholder" />
          <input v-else v-model="values[f.id]" :type="f.type === 'date' ? 'date' : f.type === 'phone' ? 'tel' : f.type === 'number' ? 'number' : 'text'" class="input" :placeholder="f.placeholder" />
        </label>
      </template>
    </div>

    <!-- Bots fill every field; people never see this one. -->
    <label class="visually-hidden" aria-hidden="true">website <input v-model="honeypot" tabindex="-1" autocomplete="off" /></label>
    <p v-if="error" class="err">{{ error }}</p>
    <div v-if="schema.disclaimer" class="rte disclaimer" v-html="schema.disclaimer" />
    <button class="btn" :disabled="state === 'sending'">{{ (schema.submit || 'submit').toLowerCase() }}</button>
  </form>
</template>

<style scoped>
.form { max-width: 100%; }
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.sub { display: grid; gap: 6px; }
.small { font-size: 10.8px; }
.addr { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
.addr .wide { grid-column: 1 / -1; }
.check { display: flex; gap: 10px; align-items: center; margin-top: 10px; font-size: 10.8px; }
.check input { width: 16px; height: 16px; margin: 0; accent-color: #000; }
.desc a { color: inherit; }
.err { color: #a12a1a; font-size: 12px; }
.thanks { font-size: var(--p-lg); }
.disclaimer { font-size: var(--p-sm); margin-bottom: 12px; }
.btn { margin-top: 6px; }
</style>
