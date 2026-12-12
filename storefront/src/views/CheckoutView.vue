<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useCart } from '../stores/cart';
import { useSite, money } from '../stores/site';

// Our own checkout step before Stripe: who's ordering, pickup / delivery /
// shipping, which day, and where it's going. Everything shown here is priced
// by the server (/api/checkout/quote) from the database, never from the cart's
// cached prices, and the server re-checks it all again on submit. Payment
// itself happens on Stripe's hosted page.

const cart = useCart();
const site = useSite();
const route = useRoute();

const opts = ref(null);
const loadError = ref('');
const quote = ref(null);
const quoteError = ref('');
const submitError = ref('');
const busy = ref(false);
const showAllDates = ref(false);

const method = ref('');
const date = ref('');
const location = ref('');
const note = ref('');
const customer = reactive({ name: '', email: '', phone: '' });
const recipient = reactive({ name: '', phone: '', address1: '', address2: '', city: 'Chicago', state: 'IL', zip: '' });
const sameAsMe = ref(false);

const lines = computed(() => cart.lines.map((l) => ({ sku: l.sku, qty: l.qty, fields: l.fields || {} })));
const METHOD_LABEL = { pickup: 'pick up', delivery: 'local delivery', shipping: 'shipping', digital: 'no delivery needed' };

async function post(path, body) {
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'something went wrong. please try again.'), { status: res.status });
  return data;
}

async function loadOptions() {
  if (!cart.lines.length) return;
  try {
    opts.value = await post('/checkout/options', { lines: lines.value });
    loadError.value = '';
    if (!opts.value.methods.includes(method.value)) method.value = opts.value.methods[0] || '';
    if (!location.value) location.value = opts.value.locations[0]?.id || '';
  } catch (e) {
    loadError.value = e.status === 404 || e.status === 502 ? 'online checkout isn’t open yet. to order now, email hello@nerinefloral.com or call 312.210.0251.' : e.message;
  }
}
onMounted(loadOptions);
watch(() => cart.count, loadOptions);

const dates = computed(() => opts.value?.dates?.[method.value] || []);
watch([method, dates], () => {
  if (!dates.value.includes(date.value)) date.value = '';
});
const visibleDates = computed(() => (showAllDates.value ? dates.value : dates.value.slice(0, 12)));
const needsDate = computed(() => method.value === 'pickup' || method.value === 'delivery');
const needsAddress = computed(() => method.value === 'delivery' || method.value === 'shipping');

watch(sameAsMe, (on) => {
  if (on) {
    recipient.name = customer.name;
    recipient.phone = customer.phone;
  }
});

// Re-quote whenever something that changes the price changes. The zip decides
// the delivery zone, so wait until it's five digits.
let timer;
watch(
  () => [method.value, date.value, location.value, recipient.zip, cart.count],
  () => {
    clearTimeout(timer);
    timer = setTimeout(refreshQuote, 250);
  }
);
async function refreshQuote() {
  quoteError.value = '';
  if (!method.value || !cart.lines.length) return (quote.value = null);
  if (needsDate.value && !date.value) return (quote.value = null);
  if (method.value === 'delivery' && !/^\d{5}$/.test(recipient.zip.trim())) return (quote.value = null);
  try {
    quote.value = await post('/checkout/quote', {
      lines: lines.value, method: method.value, date: date.value, location: location.value, recipient: { zip: recipient.zip.trim() },
    });
  } catch (e) {
    quote.value = null;
    quoteError.value = e.message;
  }
}

async function pay() {
  submitError.value = '';
  if (needsDate.value && !date.value) return (submitError.value = `please choose a ${method.value} day.`);
  busy.value = true;
  try {
    const out = await post('/checkout', {
      lines: lines.value,
      method: method.value,
      date: date.value || null,
      location: method.value === 'pickup' ? location.value : null,
      customer: { ...customer },
      recipient: needsAddress.value ? { ...recipient, name: recipient.name || customer.name } : null,
      note: note.value,
    });
    window.location.href = out.url;
  } catch (e) {
    submitError.value = e.message;
    busy.value = false;
  }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function dayParts(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  return { wd: WD[d.getUTCDay()], md: `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` };
}
const pickupLocation = computed(() => opts.value?.locations.find((l) => l.id === location.value));
</script>

<template>
  <section class="checkout">
    <h1 class="t-h2">checkout</h1>
    <p v-if="route.query.cancelled" class="banner">payment was cancelled. your cart is still here whenever you’re ready.</p>

    <template v-if="!cart.lines.length">
      <p class="empty">your cart is empty.</p>
      <RouterLink to="/shop" class="btn outline">continue shopping</RouterLink>
    </template>

    <p v-else-if="loadError" class="err block">{{ loadError }} <RouterLink to="/cart">back to cart</RouterLink></p>

    <form v-else-if="opts" class="layout" @submit.prevent="pay">
      <div class="steps">
        <fieldset>
          <legend class="t-h4">your details</legend>
          <div class="pair">
            <div class="field"><label class="label" for="c-name">name<span class="req">(required)</span></label><input id="c-name" v-model="customer.name" class="input keep" autocomplete="name" required /></div>
            <div class="field"><label class="label" for="c-phone">phone</label><input id="c-phone" v-model="customer.phone" class="input" type="tel" autocomplete="tel" /></div>
          </div>
          <div class="field"><label class="label" for="c-email">email<span class="req">(required)</span></label><input id="c-email" v-model="customer.email" class="input" type="email" autocomplete="email" required /><span class="desc">your receipt and pickup / delivery updates go here.</span></div>
        </fieldset>

        <fieldset>
          <legend class="t-h4">how would you like it?</legend>
          <div class="methods">
            <label v-for="m in opts.methods" :key="m" class="method" :class="{ on: method === m }">
              <input v-model="method" type="radio" :value="m" />
              <span class="m-name">{{ METHOD_LABEL[m] }}</span>
              <span v-if="m === 'pickup' && opts.locations.length === 1" class="m-sub">{{ opts.locations[0].name }}</span>
              <span v-if="m === 'shipping' && opts.shipping" class="m-sub">{{ money(opts.shipping.rate) }}<template v-if="opts.shipping.note"> · {{ opts.shipping.note }}</template></span>
              <span v-if="m === 'delivery'" class="m-sub">select chicago zip codes</span>
            </label>
          </div>
          <p v-if="!opts.methods.length" class="err">we can’t fulfill this cart online right now. please email hello@nerinefloral.com.</p>
          <p v-else-if="!opts.methods.includes('shipping') && opts.shipping" class="desc">fresh flowers can’t be shipped, so orders with flowers are pickup or local delivery.</p>

          <div v-if="method === 'pickup' && opts.locations.length > 1" class="field">
            <label class="label" for="loc">pickup location</label>
            <select id="loc" v-model="location" class="input">
              <option v-for="l in opts.locations" :key="l.id" :value="l.id">{{ l.name }}</option>
            </select>
          </div>
          <p v-if="method === 'pickup' && pickupLocation" class="desc keep">
            {{ pickupLocation.address }}<template v-if="pickupLocation.window"> · pickup {{ pickupLocation.window }}</template>
          </p>
        </fieldset>

        <fieldset v-if="needsDate">
          <legend class="t-h4">{{ method === 'pickup' ? 'pickup day' : 'delivery day' }}</legend>
          <div v-if="dates.length" class="dates">
            <button v-for="d in visibleDates" :key="d" type="button" class="date" :class="{ on: date === d }" @click="date = d">
              <span>{{ dayParts(d).wd }}</span><strong>{{ dayParts(d).md }}</strong>
            </button>
            <button v-if="dates.length > 12 && !showAllDates" type="button" class="date more" @click="showAllDates = true">later dates</button>
          </div>
          <p v-else class="err">no {{ method }} days are open right now. please try another option or email us.</p>
        </fieldset>

        <fieldset v-if="needsAddress">
          <legend class="t-h4">{{ method === 'delivery' ? 'who is it for?' : 'ship to' }}</legend>
          <label v-if="method === 'delivery'" class="check"><input v-model="sameAsMe" type="checkbox" /> it’s for me</label>
          <div class="pair">
            <div class="field"><label class="label" for="r-name">name<span class="req">(required)</span></label><input id="r-name" v-model="recipient.name" class="input keep" required /></div>
            <div class="field"><label class="label" for="r-phone">phone<span v-if="method === 'delivery'" class="req">(required, in case we can’t get in)</span></label><input id="r-phone" v-model="recipient.phone" class="input" type="tel" :required="method === 'delivery'" /></div>
          </div>
          <div class="field"><label class="label" for="r-a1">address<span class="req">(required)</span></label><input id="r-a1" v-model="recipient.address1" class="input keep" autocomplete="address-line1" required /></div>
          <div class="field"><label class="label" for="r-a2">apartment, suite, buzzer</label><input id="r-a2" v-model="recipient.address2" class="input keep" autocomplete="address-line2" /></div>
          <div class="triple">
            <div class="field"><label class="label" for="r-city">city</label><input id="r-city" v-model="recipient.city" class="input keep" required /></div>
            <div class="field"><label class="label" for="r-state">state</label><input id="r-state" v-model="recipient.state" class="input keep" maxlength="2" required /></div>
            <div class="field"><label class="label" for="r-zip">zip<span class="req">(required)</span></label><input id="r-zip" v-model="recipient.zip" class="input" inputmode="numeric" maxlength="10" autocomplete="postal-code" required /></div>
          </div>
        </fieldset>

        <fieldset>
          <legend class="t-h4">anything else?</legend>
          <div class="field">
            <textarea v-model="note" class="input keep" placeholder="delivery instructions, timing, allergies…" />
            <span class="desc">gift notes you added to items in your cart will be included with them.</span>
          </div>
        </fieldset>
      </div>

      <aside class="summary">
        <h2 class="t-h4">order summary</h2>
        <div v-for="l in cart.lines" :key="l.id" class="s-line">
          <img v-if="l.image" :src="site.media(l.image, 300)" alt="" />
          <div>
            <div>{{ l.title }} <span v-if="l.qty > 1">× {{ l.qty }}</span></div>
            <div class="muted">{{ Object.values(l.options).filter(Boolean).join(' / ') }}</div>
          </div>
          <div class="amt">{{ money(l.price * l.qty) }}</div>
        </div>
        <div class="totals">
          <div class="row"><span>subtotal</span><span>{{ money(quote?.subtotal ?? opts.subtotal) }}</span></div>
          <div v-for="f in quote?.fees || []" :key="f.name" class="row"><span>{{ f.name }}</span><span>{{ money(f.amount) }}</span></div>
          <div v-if="!quote && method === 'delivery'" class="row muted"><span>delivery</span><span>enter a zip</span></div>
          <div class="row"><span>tax</span><span class="muted">{{ quote?.taxNote ? 'added at payment' : '—' }}</span></div>
          <div class="row total"><span>total</span><span>{{ quote ? money(quote.total) : '—' }}</span></div>
        </div>
        <p v-if="quoteError" class="err">{{ quoteError }}</p>
        <p v-if="submitError" class="err">{{ submitError }}</p>
        <button class="btn pay" :disabled="busy || !quote">{{ busy ? 'one moment…' : 'continue to payment' }}</button>
        <p class="muted small">you’ll pay on stripe’s secure page and come right back here.</p>
        <RouterLink to="/cart" class="small">edit cart</RouterLink>
      </aside>
    </form>
  </section>
</template>

<style scoped>
.checkout { padding: calc(var(--header-h) + 2vw) var(--gutter) 10vw; min-height: 70vh; }
.empty { margin: 24px 0; }
.banner { margin: 18px 0 0; padding: 12px 14px; border: 1px solid var(--ink); max-width: 620px; }
.block { margin-top: 24px; }
.layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, 400px); gap: 5vw; margin-top: 28px; align-items: start; }
fieldset { border: 0; border-top: 1px solid var(--rule); margin: 0 0 28px; padding: 18px 0 0; min-width: 0; }
legend { padding: 0 0 14px; float: left; width: 100%; }
legend + * { clear: both; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.triple { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 14px; }
.keep { text-transform: none; }
.methods { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-bottom: 14px; clear: both; }
.method { border: 1px solid var(--field-border); padding: 14px; cursor: pointer; display: grid; gap: 4px; }
.method input { position: absolute; opacity: 0; pointer-events: none; }
.method.on { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); }
.m-name { font-size: var(--p-lg); }
.m-sub { color: var(--muted); font-size: 11px; }
.dates { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; clear: both; }
.date { border: 1px solid var(--field-border); background: none; padding: 10px 6px; display: grid; gap: 2px; cursor: pointer; font: inherit; color: inherit; text-transform: lowercase; }
.date span { color: var(--muted); font-size: 11px; }
.date.on { background: var(--ink); color: var(--bg); border-color: var(--ink); }
.date.on span { color: inherit; opacity: 0.75; }
.date.more { align-content: center; color: var(--muted); }
.check { display: flex; gap: 8px; align-items: center; margin-bottom: 14px; clear: both; }
.desc { color: var(--muted); font-size: 10.8px; margin: 0; }
.summary { position: sticky; top: calc(var(--header-h) + 24px); display: grid; gap: 12px; border-top: 1px solid var(--rule); padding-top: 18px; }
.s-line { display: grid; grid-template-columns: 48px 1fr auto; gap: 12px; align-items: center; }
.s-line img { width: 48px; aspect-ratio: 3 / 4; object-fit: cover; }
.muted { color: var(--muted); }
.small { font-size: 11px; margin: 0; }
.totals { display: grid; gap: 6px; border-top: 1px solid var(--rule); padding-top: 12px; }
.row { display: flex; justify-content: space-between; gap: 10px; }
.row.total { font-size: var(--p-lg); border-top: 1px solid var(--rule); padding-top: 8px; margin-top: 4px; }
.err { color: #a12a1a; margin: 0; }
.pay { width: 100%; height: 55px; }
@media (max-width: 900px) {
  .layout { grid-template-columns: 1fr; }
  .summary { position: static; }
}
@media (max-width: 767px) {
  .checkout { padding: calc(var(--header-h) + 24px) var(--gutter-mobile) 14vw; }
  .pair, .triple { grid-template-columns: 1fr; }
}
</style>
