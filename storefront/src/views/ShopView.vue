<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useSite } from '../stores/site';
import GridSection from '../components/GridSection.vue';

// /shop and /shop/<category>: the page's own intro section (title, copy,
// FAQ accordion), then the category list beside a 3-up product grid.
// Measured on the live site at 1280px: 220px category column, cards 2:3
// with a hover image, title only (no price) in light h4 type.

const site = useSite();
const route = useRoute();
const category = computed(() => route.params.category || null);
const page = computed(() => site.page(category.value ? `/shop/${category.value}` : '/shop'));
const intro = computed(() => (page.value?.sections || []).filter((s) => s.kind === 'grid'));
const products = computed(() => site.productsIn(category.value));
const hidden = computed(() => new Set(site.data?.hiddenCategories || []));
const navCategories = computed(() => site.categories.filter((c) => !hidden.value.has(c.slug)));
const known = computed(() => !category.value || site.categories.some((c) => c.slug === category.value) || page.value);
</script>

<template>
  <div v-if="known">
    <GridSection v-for="(s, i) in intro" :key="s.id" :section="s" :first="i === 0" :header-offset="i === 0" />
    <section class="commerce" :class="{ 'header-offset': !intro.length }">
      <nav class="cats" aria-label="shop categories">
        <RouterLink v-for="c in navCategories" :key="c.slug" :to="`/shop/${c.slug}`" :class="{ active: c.slug === category }">{{ c.name }}</RouterLink>
      </nav>
      <div class="grid">
        <RouterLink v-for="p in products" :key="p.slug" :to="`/shop/p/${p.slug}`" class="card" :aria-label="p.title">
          <div class="imgs" :class="{ hover: p.images.length > 1 }">
            <img v-if="p.images[0]" :src="site.media(p.images[0].src, 750)" :alt="p.title" loading="lazy" :style="p.images[0].focal ? { objectPosition: `${p.images[0].focal[0] * 100}% ${p.images[0].focal[1] * 100}%` } : null" />
            <img v-if="p.images[1]" class="alt" :src="site.media(p.images[1].src, 750)" alt="" loading="lazy" />
          </div>
          <h2 class="t-h4 title">{{ p.title }}</h2>
        </RouterLink>
        <p v-if="!products.length" class="empty">no products in this category yet. check back soon.</p>
      </div>
    </section>
  </div>
  <section v-else class="missing">
    <h1 class="t-h2">category not found</h1>
    <p><RouterLink to="/shop">back to the shop</RouterLink></p>
  </section>
</template>

<style scoped>
.commerce { display: grid; grid-template-columns: 220px 1fr; gap: 2vw; padding: 1.2vw var(--gutter) 8vw; }
.commerce.header-offset { padding-top: calc(var(--header-h) + 6vw); }
.cats { display: flex; flex-direction: column; gap: 10px; padding-top: 15px; position: sticky; top: 20px; align-self: start; }
.cats a { text-decoration: none; }
.cats a.active { font-weight: 600; }
.cats a:hover { text-decoration: underline; text-underline-offset: 3px; }
.grid { display: grid; grid-template-columns: repeat(3, 1fr); column-gap: 2vw; row-gap: 2vw; }
.card { text-decoration: none; display: grid; gap: 14px; align-content: start; }
.imgs { position: relative; aspect-ratio: 2 / 3; overflow: hidden; background: #e6e6e6; }
.imgs img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: opacity 0.4s; }
.imgs .alt { opacity: 0; }
.card:hover .imgs.hover .alt { opacity: 1; }
.title { font-size: var(--h4); }
.empty { grid-column: 1 / -1; color: var(--muted); }
.missing { padding: calc(var(--header-h) + 8vw) var(--gutter) 10vw; min-height: 60vh; }
@media (max-width: 767px) {
  .commerce { grid-template-columns: 1fr; padding: 6vw var(--gutter-mobile) 14vw; gap: 24px; }
  .cats { position: static; flex-direction: row; flex-wrap: wrap; gap: 8px 16px; padding-top: 0; }
  .grid { grid-template-columns: 1fr; row-gap: 32px; }
}
</style>
