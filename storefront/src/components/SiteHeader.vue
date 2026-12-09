<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useSite } from '../stores/site';
import { useCart } from '../stores/cart';

// Absolute header over the first section, as on Squarespace: logo left, nav
// right, ● before the current section's link. Burger menu below 768px.
const site = useSite();
const cart = useCart();
const route = useRoute();
const open = ref(false);
watch(() => route.fullPath, () => (open.value = false));

const nav = computed(() => site.data?.nav || []);
const isActive = (href) => route.path === href || route.path.startsWith(href + '/');
const logo = computed(() => (site.site.logo ? site.media(site.site.logo, 500) : null));
// Over a dark ("black" theme) first section the header turns light, as on Squarespace.
const dark = computed(() => {
  const path = route.name === 'shop' ? (route.params.category ? `/shop/${route.params.category}` : '/shop') : route.path;
  return site.page(path)?.sections?.[0]?.theme === 'black';
});
</script>

<template>
  <header class="header" :class="{ dark }">
    <RouterLink to="/" class="logo" aria-label="nerine home">
      <img v-if="logo" :src="logo" alt="nerine" />
      <span v-else class="wordmark">nerine</span>
    </RouterLink>
    <nav class="nav desktop">
      <RouterLink v-for="n in nav" :key="n.href" :to="n.href" :class="{ active: isActive(n.href) }">{{ n.label }}</RouterLink>
      <RouterLink to="/cart" :class="{ active: route.path === '/cart' }">cart<span v-if="cart.count"> ({{ cart.count }})</span></RouterLink>
    </nav>
    <RouterLink to="/cart" class="mobile-cart">({{ cart.count }})</RouterLink>
    <button class="burger" :aria-expanded="open" aria-label="menu" @click="open = !open">
      <span /><span />
    </button>
    <div v-if="open" class="menu">
      <RouterLink v-for="n in nav" :key="n.href" :to="n.href" :class="{ active: isActive(n.href) }">{{ n.label }}</RouterLink>
      <RouterLink to="/cart">cart<span v-if="cart.count"> ({{ cart.count }})</span></RouterLink>
    </div>
  </header>
</template>

<style scoped>
.header {
  position: absolute; top: 0; left: 0; right: 0; z-index: 10;
  display: flex; align-items: center; justify-content: space-between;
  padding: 0.4vw var(--gutter); min-height: var(--header-h);
}
.header.dark { color: #f0f0f0; }
.header.dark .logo img { filter: invert(1) brightness(0.94); }
.logo { display: block; }
.logo img { height: 24px; width: auto; }
.wordmark { font: 300 24px/1 Georgia, serif; }
.nav { display: flex; gap: 1.2vw; }
.nav a { text-decoration: none; position: relative; }
.nav a.active::before { content: '●'; font-size: 0.7em; margin-right: 1px; vertical-align: 0.12em; }
.nav a:hover { text-decoration: underline; text-underline-offset: 3px; }
.burger { display: none; background: none; border: 0; width: 28px; height: 28px; padding: 6px 2px; cursor: pointer; flex-direction: column; justify-content: space-between; }
.burger span { display: block; height: 1px; background: currentColor; }
.menu { display: none; }
.mobile-cart { display: none; }

@media (max-width: 767px) {
  .header { padding: 12px var(--gutter-mobile); }
  .nav.desktop { display: none; }
  .logo img { height: 30px; }
  .mobile-cart { display: block; margin-left: auto; margin-right: 34px; text-decoration: none; }
  .burger { display: flex; height: 18px; }
  .menu {
    display: flex; flex-direction: column; gap: 14px; position: fixed; inset: 0; z-index: -1;
    background: var(--bg); padding: 96px var(--gutter-mobile) 40px; font: 300 var(--h2) / 1.1 var(--font-light);
  }
  .menu a { text-decoration: none; }
  .menu a.active::before { content: '● '; font-size: 0.5em; vertical-align: 0.3em; }
}
</style>
