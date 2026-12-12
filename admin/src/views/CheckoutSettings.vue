<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../api';

// Everything checkout needs to know that isn't a product: where people can pick
// up, which zips get delivery and for how much, whether anything ships, and
// how far ahead orders must be placed. Open/closed days come from the
// schedule's calendar (settings → deliveries, plus per-date exceptions).
const error = ref('');
const flash = ref('');
const locations = ref([]);
const zones = ref([]);
const shipping = ref({ enabled: false, flat_rate: 0, note: '' });
const lead = ref({ lead_days: 1, cutoff_hour: 14, max_days_ahead: 60 });
const mediaSource = ref({ mode: 'cdn', imageBase: '' });

const dollars = (c) => (c == null ? '' : (c / 100).toFixed(0));
const toCents = (s) => (String(s ?? '').trim() === '' ? null : Math.round(Number(String(s).replace(/[$,]/g, '')) * 100));

onMounted(async () => {
  try {
    const { settings: s } = await api.get('/settings');
    locations.value = s.pickup_locations || [];
    zones.value = (s.delivery_zones || []).map((z) => ({ ...z, zipsText: (z.zips || []).join(', '), feeText: dollars(z.fee), minText: dollars(z.min_order) }));
    shipping.value = { note: '', ...(s.shipping || {}), rateText: dollars(s.shipping?.flat_rate) };
    lead.value = { ...lead.value, ...(s.order_lead || {}) };
    mediaSource.value = s.media_source || mediaSource.value;
  } catch (e) {
    error.value = e.message;
  }
});

function addZone() {
  zones.value.push({ id: `zone-${zones.value.length + 1}`, name: '', zipsText: '', feeText: '15', minText: '50' });
}
function addLocation() {
  locations.value.push({ id: `location-${locations.value.length + 1}`, name: '', address: '', window: '', enabled: true });
}

async function save() {
  error.value = '';
  try {
    const body = {
      pickup_locations: locations.value.map(({ id, name, address, window, enabled }) => ({ id, name, address, window, enabled: !!enabled })),
      delivery_zones: zones.value.map((z) => ({
        id: z.id, name: z.name,
        zips: z.zipsText.split(/[\s,]+/).filter(Boolean),
        fee: toCents(z.feeText) ?? 0,
        min_order: toCents(z.minText),
      })),
      shipping: { enabled: !!shipping.value.enabled, flat_rate: toCents(shipping.value.rateText) ?? 0, note: shipping.value.note || '' },
      order_lead: { lead_days: Number(lead.value.lead_days), cutoff_hour: Number(lead.value.cutoff_hour), max_days_ahead: Number(lead.value.max_days_ahead) },
      media_source: mediaSource.value,
    };
    for (const z of body.delivery_zones) {
      const bad = z.zips.find((zip) => !/^\d{5}$/.test(zip));
      if (bad) throw new Error(`"${bad}" in ${z.name || 'a zone'} isn't a 5-digit zip`);
      if (!z.zips.length) throw new Error(`${z.name || 'a zone'} needs at least one zip`);
    }
    await api.put('/settings', body);
    flash.value = 'saved';
    setTimeout(() => (flash.value = ''), 2000);
  } catch (e) {
    error.value = e.message;
  }
}
const hourLabel = (h) => (h === 0 ? 'midnight' : h === 12 ? 'noon' : h === 24 ? 'no cutoff' : h < 12 ? `${h} am` : `${h - 12} pm`);
</script>

<template>
  <div class="page" style="max-width: 900px">
    <div class="page-head">
      <div>
        <RouterLink to="/settings" class="small muted">← settings</RouterLink>
        <h1>checkout</h1>
        <p>how online orders can be fulfilled. open and closed days follow the schedule.</p>
      </div>
      <div class="row">
        <span v-if="flash" class="chip ok">{{ flash }}</span>
        <button class="primary" @click="save">save</button>
      </div>
    </div>
    <p v-if="error" class="banner alert">{{ error }}</p>

    <section class="card card-pad block">
      <h2>ordering ahead</h2>
      <div class="row">
        <label class="field">earliest day <select v-model.number="lead.lead_days"><option :value="0">same day</option><option v-for="n in [1, 2, 3, 4, 5, 6, 7]" :key="n" :value="n">{{ n }} day{{ n > 1 ? 's' : '' }} ahead</option></select></label>
        <label class="field">orders after <select v-model.number="lead.cutoff_hour"><option v-for="h in [10, 11, 12, 13, 14, 15, 16, 17, 18, 24]" :key="h" :value="h">{{ hourLabel(h) }}</option></select></label>
        <label class="field">book up to <input v-model.number="lead.max_days_ahead" type="number" min="1" max="365" style="width: 80px" /></label>
      </div>
      <p class="muted small">orders after the cutoff count as the next day. “book up to” is days from today.</p>
    </section>

    <section class="card card-pad block">
      <div class="row"><h2>pickup</h2><span class="spacer" /><button class="sm" @click="addLocation">add location</button></div>
      <div v-for="(l, i) in locations" :key="i" class="grid-row loc">
        <label class="check"><input v-model="l.enabled" type="checkbox" /> on</label>
        <input v-model="l.name" placeholder="name" />
        <input v-model="l.address" placeholder="address" class="keep" />
        <input v-model="l.window" placeholder="pickup window, e.g. 12–6 pm" />
        <button class="ghost sm danger" @click="locations.splice(i, 1)">×</button>
      </div>
    </section>

    <section class="card card-pad block">
      <div class="row"><h2>local delivery</h2><span class="spacer" /><button class="sm" @click="addZone">add zone</button></div>
      <p v-if="!zones.length" class="banner warn">no delivery zones yet, so checkout only offers pickup. add the zips you deliver to.</p>
      <div v-for="(z, i) in zones" :key="i" class="zone">
        <div class="grid-row">
          <input v-model="z.name" placeholder="zone name, e.g. near north" />
          <label class="inline">fee $<input v-model="z.feeText" inputmode="decimal" style="width: 60px" /></label>
          <label class="inline">min order $<input v-model="z.minText" inputmode="decimal" placeholder="—" style="width: 60px" /></label>
          <button class="ghost sm danger" @click="zones.splice(i, 1)">×</button>
        </div>
        <textarea v-model="z.zipsText" rows="2" placeholder="zips, comma separated: 60622, 60647, 60651" />
      </div>
      <p class="muted small">delivery days are the “usual delivery days” in settings, minus closed days. a zip in two zones uses the first.</p>
    </section>

    <section class="card card-pad block">
      <h2>shipping</h2>
      <label class="check"><input v-model="shipping.enabled" type="checkbox" /> ship orders that have no fresh items (merch, vessels, dried)</label>
      <div v-if="shipping.enabled" class="row">
        <label class="inline">flat rate $<input v-model="shipping.rateText" inputmode="decimal" style="width: 70px" /></label>
        <input v-model="shipping.note" placeholder="note at checkout, e.g. ships in 3–5 days" style="flex: 1" />
      </div>
    </section>

    <section class="card card-pad block">
      <h2>product photos</h2>
      <label class="radio"><input v-model="mediaSource.mode" type="radio" value="cdn" /> squarespace's image cdn <span class="muted small">works until the squarespace site is cancelled</span></label>
      <label class="radio"><input v-model="mediaSource.mode" type="radio" value="bucket" /> our storage <span class="muted small">switch after the photo archive is copied over (npm run media:upload)</span></label>
      <p class="muted small">photos uploaded in petal hq always come from our storage.</p>
    </section>
  </div>
</template>

<style scoped>
.block { display: grid; gap: 12px; margin-bottom: 18px; }
.grid-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.grid-row input { flex: 1; min-width: 120px; }
.grid-row input[type="checkbox"] { flex: none; min-width: 0; }
.loc .check { flex: 0 0 auto; }
.zone { display: grid; gap: 6px; padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.zone:last-of-type { border-bottom: 0; }
.zone textarea { width: 100%; }
.inline { display: inline-flex; gap: 4px; align-items: center; font-size: 12px; color: var(--ink-2); }
.inline input { flex: none; min-width: 0; }
.check, .radio { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
</style>
