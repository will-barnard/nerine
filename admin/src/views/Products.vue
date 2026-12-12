<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../api';
import { cents, mediaUrl } from '../media';

const products = ref([]);
const categories = ref([]);
const media = ref(null);
const error = ref('');
const flash = ref('');
const filter = ref('');
const cat = ref('');
const importing = ref(false);

async function load() {
  try {
    const d = await api.get('/products');
    products.value = d.products;
    categories.value = d.categories;
    media.value = d.media;
  } catch (e) {
    error.value = e.message;
  }
}
onMounted(load);

// First run: pull the catalog from the storefront's Squarespace snapshot.
// Re-running later only adds new products and refreshes copy; stock,
// visibility and prices edited here are kept unless "overwrite" is used.
async function importSnapshot(overwrite = false) {
  if (overwrite && !confirm('overwrite every product with the snapshot? edits made here (prices, stock, copy) will be lost.')) return;
  importing.value = true;
  error.value = '';
  try {
    const r = await api.post(`/products/import${overwrite ? '?overwrite=1' : ''}`, {});
    flash.value = `imported ${r.imported.products} products (${r.imported.created} new)`;
    setTimeout(() => (flash.value = ''), 4000);
    await load();
  } catch (e) {
    error.value = e.message;
  } finally {
    importing.value = false;
  }
}

async function toggleVisible(p) {
  try {
    const { product } = await api.get(`/products/${p.id}`);
    await api.put(`/products/${p.id}`, { ...product, visible: !p.visible });
    p.visible = !p.visible;
  } catch (e) {
    error.value = e.message;
  }
}

const shown = computed(() => {
  const q = filter.value.trim().toLowerCase();
  return products.value.filter(
    (p) => (!q || p.title.toLowerCase().includes(q)) && (!cat.value || p.categories.includes(cat.value))
  );
});
const catName = (slug) => categories.value.find((c) => c.slug === slug)?.name || slug;
const price = (p) => (p.minPrice === p.maxPrice ? cents(p.minPrice) : `${cents(p.minPrice)}–${cents(p.maxPrice)}`);
const KIND = { local: 'flowers', shippable: 'ships', digital: 'gift card' };
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>products</h1>
        <p>what the shop sells online. changes show on the storefront within a minute.</p>
      </div>
      <div class="row">
        <span v-if="flash" class="chip ok">{{ flash }}</span>
        <button v-if="products.length" class="ghost sm" :disabled="importing" @click="importSnapshot(false)">re-import from site snapshot</button>
        <RouterLink class="btn primary" to="/products/new">new product</RouterLink>
      </div>
    </div>
    <p v-if="error" class="banner alert">{{ error }}</p>

    <div v-if="!products.length && !error" class="card card-pad empty-state">
      <h2>no products yet</h2>
      <p class="muted">import the catalog captured from the squarespace site — every product, variant, price and stock count — then edit it here.</p>
      <button class="primary" :disabled="importing" @click="importSnapshot(false)">{{ importing ? 'importing…' : 'import from site snapshot' }}</button>
    </div>

    <template v-else>
      <div class="row filters">
        <input v-model="filter" placeholder="search products" />
        <select v-model="cat">
          <option value="">all categories</option>
          <option v-for="c in categories" :key="c.slug" :value="c.slug">{{ c.name }}{{ c.hidden ? ' (hidden)' : '' }}</option>
        </select>
        <span class="spacer" />
        <span class="muted small">{{ shown.length }} of {{ products.length }}</span>
      </div>
      <div class="card">
        <table class="data">
          <thead>
            <tr><th /><th>product</th><th>category</th><th>price</th><th>stock</th><th>sells as</th><th>on site</th></tr>
          </thead>
          <tbody>
            <tr v-for="p in shown" :key="p.id" class="clickable" @click="$router.push(`/products/${p.id}`)">
              <td style="width: 56px"><img v-if="p.image" :src="mediaUrl(p.image, media, 100)" class="thumb" alt="" loading="lazy" /></td>
              <td>
                {{ p.title.toLowerCase() }}
                <div class="small muted">{{ p.variantCount }} variant{{ p.variantCount === 1 ? '' : 's' }}</div>
              </td>
              <td class="small">{{ p.categories.map(catName).join(', ') }}</td>
              <td>{{ price(p) }}</td>
              <td>
                <span v-if="p.soldOut" class="chip alert">sold out</span>
                <span v-else-if="p.stock === null" class="muted">—</span>
                <span v-else :class="{ 'chip warn': p.stock <= 3 }">{{ p.stock }}</span>
              </td>
              <td>
                <span class="chip" :class="{ grey: !p.purchasable }">{{ p.purchasable ? KIND[p.fulfillment] : 'not sold online' }}</span>
              </td>
              <td @click.stop>
                <button class="sm" :class="p.visible ? 'ghost' : ''" @click="toggleVisible(p)">{{ p.visible ? 'visible' : 'hidden' }}</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="muted small" style="margin-top: 14px">
        stock “—” means unlimited (made to order). variants with stock show as sold out on the site at 0.
      </p>
    </template>
  </div>
</template>

<style scoped>
.filters { margin-bottom: 14px; }
.thumb { width: 44px; height: 54px; object-fit: cover; display: block; background: var(--fill); }
.empty-state { display: grid; gap: 12px; justify-items: start; max-width: 560px; }
.empty-state p { margin: 0; }
</style>
