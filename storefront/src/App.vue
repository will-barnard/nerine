<script setup>
import { computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useSite } from './stores/site';
import { useCart } from './stores/cart';
import SiteHeader from './components/SiteHeader.vue';
import GridSection from './components/GridSection.vue';

const site = useSite();
const cart = useCart();
const route = useRoute();
onMounted(() => site.load());

// The homepage hides the site header and footer and shows a floating cart
// button instead. Squarespace sets this per page, and the snapshot records it.
const currentPage = computed(() => (route.name === 'page' ? site.page(route.path) : null));
const chrome = computed(() => currentPage.value?.headerVisible !== false);

// Page title and description follow the Squarespace page settings.
watch(
  () => [route.fullPath, site.ready],
  () => {
    const p = currentPage.value;
    if (p?.title) document.title = p.title;
    const desc = p?.desc || site.site.description;
    if (desc) document.querySelector('meta[name=description]')?.setAttribute('content', desc);
  },
  { immediate: true }
);
</script>

<template>
  <div v-if="site.error" class="boot-error">the site content couldn't be loaded ({{ site.error }}).</div>
  <template v-else-if="site.ready">
    <SiteHeader v-if="chrome" />
    <main>
      <RouterView :key="route.path" />
    </main>
    <footer v-if="chrome" class="footer">
      <GridSection v-for="s in site.data.footer" :key="s.id" :section="s" />
    </footer>
    <RouterLink v-else to="/cart" class="float-cart">cart {{ cart.count }}</RouterLink>
    <div v-if="site.data.sample" class="sample-note">sample content: run tools/site-snapshot to load the real site</div>
  </template>
</template>

<style scoped>
.float-cart {
  position: fixed; right: 2vw; bottom: 2vw; z-index: 20; background: #000; color: #fff; text-decoration: none;
  border-radius: 10px; padding: 14px 12px; font-size: 11px;
}
.boot-error { padding: 40px var(--gutter); }
.sample-note { position: fixed; left: 10px; bottom: 10px; z-index: 50; background: #ffe9a8; padding: 4px 8px; font-size: 11px; }
</style>
