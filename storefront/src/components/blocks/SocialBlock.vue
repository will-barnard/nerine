<script setup>
defineProps({ block: { type: Object, required: true } });
const label = (u) => (/instagram/.test(u) ? 'instagram' : /tiktok/.test(u) ? 'tiktok' : u);
</script>

<template>
  <div class="social">
    <a v-for="u in block.links" :key="u" :href="u" target="_blank" rel="noopener" :aria-label="label(u)">
      <svg v-if="/instagram/.test(u)" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="1.6" />
        <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.6" />
        <circle cx="17.3" cy="6.7" r="1" fill="currentColor" />
      </svg>
      <span v-else>{{ label(u) }}</span>
    </a>
  </div>
</template>

<style scoped>
.social { display: flex; gap: 12px; align-items: center; }
</style>
