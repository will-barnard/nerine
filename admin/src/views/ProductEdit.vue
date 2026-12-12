<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import { mediaUrl } from '../media';

// One product: copy, how it's fulfilled, categories, photos and the variant
// table (price/stock per option combination). Saving replaces the product
// as a whole, so what's on screen is exactly what's stored.
const route = useRoute();
const router = useRouter();
const isNew = route.params.id === 'new';

const p = ref(null);
const categories = ref([]);
const forms = ref({});
const media = ref(null);
const error = ref('');
const saving = ref(false);
const uploading = ref(0);
const dirty = ref(false);
const newOption = ref('');

const blank = () => ({
  title: '', slug: '', description: '', body: '', fulfillment: 'local', purchasable: true, not_purchasable_note: '',
  visible: false, options: [], images: [], categories: [], order_form: null,
  variants: [{ sku: '', options: {}, price: 0, sale_price: null, stock: null, image: null }],
});

onMounted(async () => {
  try {
    const list = await api.get('/products');
    categories.value = list.categories;
    media.value = list.media;
    const catalog = await fetch('/api/catalog').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    forms.value = catalog.forms || {};
    p.value = isNew ? blank() : (await api.get(`/products/${route.params.id}`)).product;
  } catch (e) {
    error.value = e.message;
  }
});

const markDirty = () => (dirty.value = true);

// Prices are cents in the database and dollars on screen.
const dollars = (c) => (c == null ? '' : (c / 100).toFixed(2));
const toCents = (s) => (String(s).trim() === '' ? null : Math.round(Number(String(s).replace(/[$,]/g, '')) * 100));

function setPrice(v, field, value) {
  const c = toCents(value);
  v[field] = field === 'price' ? c ?? 0 : c;
  markDirty();
}
function setStock(v, value) {
  v.stock = String(value).trim() === '' ? null : Math.max(0, parseInt(value, 10) || 0);
  markDirty();
}

function slugify() {
  if (!p.value.slug && p.value.title) {
    p.value.slug = p.value.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
}

// Options: "size", "ribbon"… every variant has a value for each.
function addOption() {
  const name = newOption.value.trim().toLowerCase();
  if (!name || p.value.options.includes(name)) return;
  p.value.options.push(name);
  for (const v of p.value.variants) v.options[name] = v.options[name] || '';
  newOption.value = '';
  markDirty();
}
function removeOption(o) {
  if (!confirm(`remove the "${o}" option from every variant?`)) return;
  p.value.options = p.value.options.filter((x) => x !== o);
  for (const v of p.value.variants) delete v.options[o];
  markDirty();
}
function addVariant() {
  const last = p.value.variants[p.value.variants.length - 1];
  p.value.variants.push({
    sku: `${(p.value.slug || 'item').slice(0, 20).toUpperCase()}-${Date.now().toString(36).slice(-4).toUpperCase()}`,
    options: Object.fromEntries(p.value.options.map((o) => [o, ''])),
    price: last?.price ?? 0, sale_price: null, stock: last?.stock ?? null, image: null,
  });
  markDirty();
}
function removeVariant(i) {
  p.value.variants.splice(i, 1);
  markDirty();
}

function moveImage(i, d) {
  const imgs = p.value.images;
  const j = i + d;
  if (j < 0 || j >= imgs.length) return;
  [imgs[i], imgs[j]] = [imgs[j], imgs[i]];
  markDirty();
}
function removeImage(i) {
  const src = p.value.images[i].src;
  p.value.images.splice(i, 1);
  for (const v of p.value.variants) if (v.image === src) v.image = null;
  markDirty();
}
async function upload(ev) {
  const files = [...ev.target.files];
  ev.target.value = '';
  for (const f of files) {
    uploading.value++;
    try {
      const { key } = await api.uploadImage(f);
      p.value.images.push({ src: key });
      markDirty();
    } catch (e) {
      error.value = `${f.name}: ${e.message}`;
    } finally {
      uploading.value--;
    }
  }
}

function toggleCategory(slug) {
  const cs = p.value.categories;
  p.value.categories = cs.includes(slug) ? cs.filter((c) => c !== slug) : [...cs, slug];
  markDirty();
}

async function save() {
  saving.value = true;
  error.value = '';
  try {
    const body = { ...p.value, variants: p.value.variants.map((v) => ({ ...v, sku: v.sku.trim() })) };
    const { product } = isNew ? await api.post('/products', body) : await api.put(`/products/${p.value.id}`, body);
    p.value = product;
    dirty.value = false;
    if (isNew) router.replace(`/products/${product.id}`);
  } catch (e) {
    error.value = e.message;
  } finally {
    saving.value = false;
  }
}
async function remove() {
  if (!confirm(`delete ${p.value.title}? past orders keep their copy. to take it off the site for now, hide it instead.`)) return;
  try {
    await api.del(`/products/${p.value.id}`);
    router.push('/products');
  } catch (e) {
    error.value = e.message;
  }
}

const storefrontPath = computed(() => (p.value?.slug ? `/shop/p/${p.value.slug}` : null));
</script>

<template>
  <div class="page" style="max-width: 1100px">
    <div class="page-head">
      <div>
        <RouterLink to="/products" class="small muted">← products</RouterLink>
        <h1>{{ isNew ? 'new product' : (p?.title || '').toLowerCase() }}</h1>
      </div>
      <div v-if="p" class="row">
        <span v-if="dirty" class="small muted">unsaved changes</span>
        <button v-if="!isNew" class="ghost sm danger" @click="remove">delete</button>
        <button class="primary" :disabled="saving || uploading > 0" @click="save">{{ saving ? 'saving…' : 'save' }}</button>
      </div>
    </div>
    <p v-if="error" class="banner alert">{{ error }}</p>

    <div v-if="p" class="layout" @input="markDirty">
      <div class="col">
        <section class="card card-pad block">
          <label class="field">title <input v-model="p.title" @blur="slugify" /></label>
          <label class="field">
            url slug
            <input v-model="p.slug" />
            <span v-if="storefrontPath" class="small muted keep">{{ storefrontPath }}</span>
          </label>
          <label class="field">
            description <span class="muted">(shown beside the photos; basic html like &lt;p&gt;, &lt;ul&gt;, &lt;strong&gt; is fine)</span>
            <textarea v-model="p.description" rows="9" class="mono" />
          </label>
        </section>

        <section class="card card-pad block">
          <div class="row"><h2>photos</h2><span class="spacer" /><span v-if="uploading" class="small muted">uploading {{ uploading }}…</span></div>
          <div class="images">
            <figure v-for="(img, i) in p.images" :key="img.src" class="img">
              <img :src="mediaUrl(img.src, media, 300)" alt="" />
              <figcaption class="row">
                <button class="ghost sm" :disabled="i === 0" title="move earlier" @click="moveImage(i, -1)">←</button>
                <button class="ghost sm" :disabled="i === p.images.length - 1" title="move later" @click="moveImage(i, 1)">→</button>
                <span class="spacer" />
                <button class="ghost sm danger" @click="removeImage(i)">remove</button>
              </figcaption>
              <span v-if="i === 0" class="first chip ok">main</span>
            </figure>
            <label class="img add">
              <input type="file" accept="image/*" multiple hidden @change="upload" />
              <span>+ add photos</span>
            </label>
          </div>
        </section>

        <section class="card card-pad block">
          <h2>variants</h2>
          <div class="row">
            <span v-for="o in p.options" :key="o" class="chip">{{ o }} <button class="x" title="remove option" @click="removeOption(o)">×</button></span>
            <input v-model="newOption" placeholder="add an option, e.g. size" style="width: 200px" @keydown.enter.prevent="addOption" />
            <button class="sm" @click="addOption">add option</button>
          </div>
          <div class="table-wrap">
            <table class="data variants">
              <thead>
                <tr>
                  <th v-for="o in p.options" :key="o">{{ o }}</th>
                  <th>price</th><th>sale</th><th>stock</th><th>photo</th><th>sku</th><th />
                </tr>
              </thead>
              <tbody>
                <tr v-for="(v, i) in p.variants" :key="i">
                  <td v-for="o in p.options" :key="o"><input v-model="v.options[o]" class="w-opt" /></td>
                  <td><input :value="dollars(v.price)" class="w-money" inputmode="decimal" @change="setPrice(v, 'price', $event.target.value)" /></td>
                  <td><input :value="dollars(v.sale_price)" class="w-money" inputmode="decimal" placeholder="—" @change="setPrice(v, 'sale_price', $event.target.value)" /></td>
                  <td><input :value="v.stock ?? ''" class="w-num" inputmode="numeric" placeholder="∞" @change="setStock(v, $event.target.value)" /></td>
                  <td>
                    <select v-model="v.image" class="w-img" @change="markDirty">
                      <option :value="null">—</option>
                      <option v-for="(img, j) in p.images" :key="img.src" :value="img.src">photo {{ j + 1 }}</option>
                    </select>
                  </td>
                  <td><input v-model="v.sku" class="w-sku" /></td>
                  <td><button class="ghost sm danger" :disabled="p.variants.length === 1" @click="removeVariant(i)">×</button></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="row">
            <button class="sm" @click="addVariant">add variant</button>
            <span class="muted small">stock empty = unlimited / made to order. a variant at 0 shows as sold out.</span>
          </div>
        </section>
      </div>

      <div class="col side-col">
        <section class="card card-pad block">
          <h3>on the site</h3>
          <label class="check"><input v-model="p.visible" type="checkbox" @change="markDirty" /> visible in the shop</label>
          <label class="check"><input v-model="p.purchasable" type="checkbox" @change="markDirty" /> can be bought online</label>
          <label v-if="!p.purchasable" class="field">
            shown instead of “add to cart”
            <textarea v-model="p.not_purchasable_note" rows="3" />
          </label>
        </section>

        <section class="card card-pad block">
          <h3>how it gets to people</h3>
          <label class="radio"><input v-model="p.fulfillment" type="radio" value="local" @change="markDirty" /> pickup or local delivery <span class="muted small">fresh flowers, plants</span></label>
          <label class="radio"><input v-model="p.fulfillment" type="radio" value="shippable" @change="markDirty" /> can also ship <span class="muted small">merch, vessels, dried</span></label>
          <label class="radio"><input v-model="p.fulfillment" type="radio" value="digital" @change="markDirty" /> nothing to deliver <span class="muted small">gift cards</span></label>
          <p class="muted small">a cart with any fresh item can only be picked up or delivered.</p>
        </section>

        <section class="card card-pad block">
          <h3>categories</h3>
          <label v-for="c in categories" :key="c.slug" class="check">
            <input type="checkbox" :checked="p.categories.includes(c.slug)" @change="toggleCategory(c.slug)" />
            {{ c.name }} <span v-if="c.hidden" class="muted small">hidden</span>
          </label>
        </section>

        <section class="card card-pad block">
          <h3>questions at add-to-cart</h3>
          <select v-model="p.order_form" @change="markDirty">
            <option :value="null">none</option>
            <option v-for="(f, id) in forms" :key="id" :value="id">{{ f.name || id }} ({{ (f.fields || []).map((x) => x.title).join(', ') }})</option>
          </select>
          <p class="muted small">e.g. the card message form. forms come from the squarespace import for now.</p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.layout { display: grid; grid-template-columns: 1fr 300px; gap: 18px; align-items: start; }
.col { display: grid; gap: 18px; min-width: 0; }
.block { display: grid; gap: 12px; }
.block h3 { font-size: 15px; }
.field input, .field textarea { width: 100%; }
.mono { font: 12px/1.5 ui-monospace, Menlo, monospace; }
.images { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 10px; }
.img { margin: 0; position: relative; border: 1px solid var(--line); background: #fff; }
.img img { width: 100%; aspect-ratio: 4 / 5; object-fit: cover; display: block; }
.img figcaption { gap: 0; padding: 2px; }
.img .first { position: absolute; top: 6px; left: 6px; }
.img.add { display: grid; place-items: center; aspect-ratio: 4 / 5; cursor: pointer; color: var(--ink-2); border-style: dashed; }
.img.add:hover { background: var(--fill); }
.table-wrap { overflow-x: auto; }
.variants td { padding: 4px 6px; }
.variants input, .variants select { padding: 4px 6px; }
.w-opt { width: 120px; }
.w-money { width: 72px; }
.w-num { width: 56px; }
.w-img { width: 86px; }
.w-sku { width: 130px; font-size: 12px; }
.chip .x { border: 0; padding: 0 0 0 4px; background: none; font-size: 13px; line-height: 1; }
.check, .radio { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.side-col { position: sticky; top: 20px; }
.side-col select { width: 100%; }
@media (max-width: 960px) { .layout { grid-template-columns: 1fr; } .side-col { position: static; } }
</style>
