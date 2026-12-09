<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useSite } from '../stores/site';
import GridSection from '../components/GridSection.vue';

const site = useSite();
const route = useRoute();
const page = computed(() => site.page(route.path));
const sections = computed(() => (page.value?.sections || []).filter((s) => s.kind === 'grid'));
</script>

<template>
  <div v-if="page">
    <GridSection
      v-for="(s, i) in sections"
      :key="s.id"
      :section="s"
      :first="i === 0"
      :header-offset="i === 0 && page.headerVisible !== false"
    />
  </div>
  <section v-else class="missing">
    <h1 class="t-h2">page not found</h1>
    <p>we couldn't find the page you were looking for. <RouterLink to="/">return home</RouterLink>.</p>
  </section>
</template>

<style scoped>
.missing { padding: calc(var(--header-h) + 8vw) var(--gutter) 10vw; min-height: 60vh; }
.missing p { margin-top: 16px; }
</style>
