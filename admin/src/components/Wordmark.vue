<script setup>
import { ref } from 'vue';

// The shop's real logotype is an image on their site (still marked DRAFT). Drop
// the final file at admin/public/logo.svg and it's used here automatically;
// until then a light serif stands in for it.
defineProps({ size: { type: Number, default: 34 } });
const hasLogo = ref(true);
// Bound rather than a literal src so Vite doesn't try to bundle a file that
// may not exist yet; it's served from admin/public at runtime.
const logoUrl = '/logo.svg';
</script>

<template>
  <img
    v-if="hasLogo"
    :src="logoUrl"
    alt="nerine"
    class="wm-img"
    :style="{ height: `${size}px` }"
    @error="hasLogo = false"
  />
  <span v-else class="wm-text" :style="{ fontSize: `${size}px` }">nerine</span>
</template>

<style scoped>
.wm-img { display: block; width: auto; }
.wm-text { font-family: var(--wordmark); font-weight: 300; line-height: 1; letter-spacing: -0.01em; color: var(--ink); }
</style>
