<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSite, priceRange, money } from '../stores/site';
import { useCart } from '../stores/cart';
import { useInternalLinks } from '../components/blocks/useInternalLinks';

// Product page, laid out as on Squarespace at 1280px: breadcrumbs, a
// thumbnail rail + main image on the left half, details on the right (title,
// price, description, one select per option, quantity, add to cart). The
// product's "additional fields" form (delivery/pickup, gift note…) opens as a
// step after add to cart, the way Squarespace shows it.
//
// Not reproduced: the Afterpay/Klarna line, which comes from Squarespace
// Payments and will return only if Stripe's equivalent is turned on.

const site = useSite();
const cart = useCart();
const route = useRoute();
const router = useRouter();
const onLinkClick = useInternalLinks();

const product = computed(() => site.product(route.params.slug));
const imgIndex = ref(0);
const qty = ref(1);
const chosen = reactive({});
const error = ref('');
const formOpen = ref(false);
const fieldValues = reactive({});
const added = ref(false);

watch(product, () => {
  imgIndex.value = 0;
  for (const k of Object.keys(chosen)) delete chosen[k];
}, { immediate: true });

// Option values in the order variants list them.
const optionValues = computed(() => {
  const p = product.value;
  if (!p) return {};
  const out = {};
  for (const o of p.options) out[o] = [...new Set(p.variants.map((v) => v.options[o]).filter(Boolean))];
  return out;
});

const variant = computed(() => {
  const p = product.value;
  if (!p) return null;
  if (!p.options.length) return p.variants[0] || null;
  if (p.options.some((o) => !chosen[o])) return null;
  return p.variants.find((v) => p.options.every((o) => v.options[o] === chosen[o])) || null;
});

// A value is selectable if some variant with it matches the other choices.
function available(option, value) {
  const p = product.value;
  return p.variants.some(
    (v) => v.options[option] === value && p.options.every((o) => o === option || !chosen[o] || v.options[o] === chosen[o]) && v.stock !== 0
  );
}

const priceText = computed(() => {
  const p = product.value;
  if (!p) return '';
  if (variant.value) return money(variant.value.sale || variant.value.price);
  const { min, max } = priceRange(p);
  return min === max ? money(min) : `from ${money(min)}`;
});

watch(variant, (v) => {
  if (!v?.image || !product.value) return;
  const i = product.value.images.findIndex((im) => im.src === v.image);
  if (i >= 0) imgIndex.value = i;
});

// Stock: null = made to order (no limit). Don't let the cart ask for more than
// exists; checkout would refuse it anyway.
const maxQty = computed(() => {
  const v = variant.value;
  if (!v || v.stock == null) return null;
  const inCart = cart.lines.filter((l) => l.sku === v.sku).reduce((n, l) => n + l.qty, 0);
  return Math.max(0, v.stock - inCart);
});
const soldOut = computed(() => {
  const p = product.value;
  if (!p) return false;
  if (variant.value) return maxQty.value === 0;
  return p.variants.length > 0 && p.variants.every((v) => v.stock === 0);
});
watch(maxQty, (m) => {
  if (m !== null && qty.value > Math.max(1, m)) qty.value = Math.max(1, m);
});

const form = computed(() => (product.value?.form ? site.data.forms?.[product.value.form] : null));

function addToCart() {
  error.value = '';
  const p = product.value;
  const missing = p.options.find((o) => !chosen[o]);
  if (missing) {
    error.value = `please select ${missing.toLowerCase()}.`;
    return;
  }
  if (!variant.value) {
    error.value = 'that combination is unavailable.';
    return;
  }
  if (form.value) {
    for (const f of form.value.fields) if (!(f.title in fieldValues)) fieldValues[f.title] = f.type === 'checkbox' ? false : '';
    formOpen.value = true;
    return;
  }
  commit();
}

function submitForm() {
  error.value = '';
  for (const f of form.value.fields) {
    const v = fieldValues[f.title];
    if (f.required && (f.type === 'checkbox' ? !v : !String(v || '').trim())) {
      error.value = f.type === 'checkbox' ? 'please confirm the checkbox to continue.' : `${f.title} is required.`;
      return;
    }
  }
  commit({ ...fieldValues });
  formOpen.value = false;
}

function commit(fields = null) {
  const p = product.value;
  const v = variant.value;
  cart.add({
    slug: p.slug,
    title: p.title,
    sku: v.sku,
    options: { ...v.options },
    price: v.sale || v.price,
    qty: qty.value,
    image: (v.image && p.images.find((i) => i.src === v.image)?.src) || p.images[0]?.src || null,
    fields,
  });
  added.value = true;
  setTimeout(() => (added.value = false), 2500);
}

const crumbCategory = computed(() => {
  const slug = product.value?.categories?.[0];
  return site.categories.find((c) => c.slug === slug) || null;
});
</script>

<template>
  <section v-if="product" class="pdp">
    <nav class="crumbs">
      <RouterLink to="/shop">shop</RouterLink>
      <span>›</span>
      <span>{{ product.title }}</span>
    </nav>
    <div class="layout">
      <div class="gallery">
        <div class="thumbs">
          <button v-for="(im, i) in product.images" :key="im.src + i" :class="{ on: i === imgIndex }" :aria-label="`image ${i + 1}`" @click="imgIndex = i">
            <img :src="site.media(im.src, 300)" alt="" loading="lazy" />
          </button>
        </div>
        <div class="main">
          <img v-if="product.images[imgIndex]" :src="site.media(product.images[imgIndex].src, 1500)" :alt="product.title" />
        </div>
      </div>

      <div class="details">
        <h1 class="t-h2">{{ product.title }}</h1>
        <p class="price t-h4">{{ priceText }}</p>
        <div class="rte desc" @click="onLinkClick" v-html="product.description" />

        <div v-for="o in product.options" :key="o" class="field opt">
          <label class="label" :for="`opt-${o}`">{{ o.toLowerCase() }}:</label>
          <select :id="`opt-${o}`" v-model="chosen[o]" class="input">
            <option :value="undefined" disabled>select {{ o.toLowerCase() }}</option>
            <option v-for="val in optionValues[o]" :key="val" :value="val" :disabled="!available(o, val)">{{ val }}</option>
          </select>
        </div>

        <p v-if="product.purchasable === false" class="note">{{ product.notPurchasableNote || 'this one isn’t available online. get in touch to order.' }}</p>
        <div v-else class="buy">
          <div class="qty">
            <button aria-label="decrease quantity" @click="qty = Math.max(1, qty - 1)">–</button>
            <span>{{ qty }}</span>
            <button aria-label="increase quantity" :disabled="maxQty !== null && qty >= maxQty" @click="qty++">+</button>
          </div>
          <button class="btn add" :disabled="soldOut" @click="addToCart">{{ soldOut ? 'sold out' : (product.addButton || 'add to cart').toLowerCase() }}</button>
        </div>
        <p v-if="variant && variant.stock > 0 && variant.stock <= 3" class="low">only {{ variant.stock }} left</p>
        <p v-if="error && !formOpen" class="err">{{ error }}</p>
        <p v-if="added" class="added">added to cart · <RouterLink to="/cart">view cart</RouterLink></p>
        <div v-if="product.body" class="rte body" @click="onLinkClick" v-html="product.body" />
      </div>
    </div>

    <div v-if="formOpen" class="scrim" @click.self="formOpen = false">
      <form class="modal" @submit.prevent="submitForm">
        <button type="button" class="close" aria-label="close" @click="formOpen = false">✕</button>
        <h2 class="t-h4">{{ form.name }}</h2>
        <div v-for="f in form.fields" :key="f.title" class="field">
          <template v-if="f.type === 'checkbox'">
            <label class="check"><input v-model="fieldValues[f.title]" type="checkbox" /> <span>{{ f.options?.[0] || f.title }}</span></label>
          </template>
          <template v-else>
            <label class="label">{{ f.title }}<span v-if="f.required" class="req">(required)</span></label>
            <span v-if="f.description" class="desc">{{ f.description }}</span>
            <textarea v-if="f.type === 'textarea'" v-model="fieldValues[f.title]" class="input" :placeholder="f.placeholder" />
            <input v-else v-model="fieldValues[f.title]" class="input" :placeholder="f.placeholder" />
          </template>
        </div>
        <p v-if="error" class="err">{{ error }}</p>
        <button class="btn">add to cart</button>
      </form>
    </div>
  </section>
  <section v-else class="missing">
    <h1 class="t-h2">product not found</h1>
    <p><RouterLink to="/shop">back to the shop</RouterLink></p>
  </section>
</template>

<style scoped>
.pdp { padding: calc(var(--header-h) + 2.4vw) var(--gutter) 8vw; }
.crumbs { display: flex; gap: 8px; margin-bottom: 1.4vw; }
.crumbs a { text-decoration: none; }
.layout { display: grid; grid-template-columns: 1fr 1fr; gap: 2vw; align-items: start; }
.gallery { display: grid; grid-template-columns: 60px 1fr; gap: 1.6vw; position: sticky; top: 20px; }
.thumbs { display: flex; flex-direction: column; gap: 12px; max-height: 58vw; overflow-y: auto; scrollbar-width: none; }
.thumbs button { padding: 0; border: 0; background: none; cursor: pointer; opacity: 0.55; }
.thumbs button.on, .thumbs button:hover { opacity: 1; }
.thumbs img { width: 60px; aspect-ratio: 3 / 4; object-fit: cover; }
.main { aspect-ratio: 3 / 4; background: #e6e6e6; }
.main img { width: 100%; height: 100%; object-fit: cover; }
.details { display: grid; gap: 0; align-content: start; max-width: 600px; }
.price { margin: 10px 0 18px; }
.desc { margin-bottom: 20px; }
.opt { margin-bottom: 14px; max-width: 274px; }
.opt .input { min-height: 46px; font-size: 11px; padding: 0 34px 0 14px; }
.buy { display: flex; gap: 12px; align-items: stretch; margin-top: 6px; }
.qty { display: flex; align-items: center; border: 1px solid var(--field-border); border-radius: 4.8px; height: 55px; }
.qty button { background: none; border: 0; width: 22px; height: 100%; cursor: pointer; font-size: 16px; }
.qty span { min-width: 22px; text-align: center; font-size: 11px; }
.add { min-width: 203px; height: 55px; }
.err { color: #a12a1a; margin: 10px 0 0; }
.added { margin: 10px 0 0; }
.note { margin: 24px 0 0; max-width: 460px; }
.low { margin: 10px 0 0; color: var(--muted); }
.body { margin-top: 28px; }
.scrim { position: fixed; inset: 0; z-index: 40; background: rgba(0, 0, 0, 0.3); display: grid; place-items: center; padding: 20px; }
.modal { position: relative; background: var(--bg); width: min(480px, 100%); max-height: 90vh; overflow-y: auto; padding: 32px 28px; border-radius: 10px; }
.modal h2 { margin-bottom: 20px; }
.close { position: absolute; top: 12px; right: 12px; background: none; border: 0; cursor: pointer; }
.check { display: flex; gap: 10px; align-items: flex-start; font-size: 11px; }
.check input { margin-top: 2px; accent-color: #000; }
.missing { padding: calc(var(--header-h) + 8vw) var(--gutter) 10vw; min-height: 60vh; }
@media (max-width: 767px) {
  .pdp { padding: calc(var(--header-h) + 24px) var(--gutter-mobile) 14vw; }
  .layout { grid-template-columns: 1fr; gap: 24px; }
  .gallery { grid-template-columns: 1fr; position: static; }
  .thumbs { flex-direction: row; order: 2; max-height: none; overflow-x: auto; }
  .thumbs img { width: 52px; }
  .add { flex: 1; min-width: 0; }
}
</style>
