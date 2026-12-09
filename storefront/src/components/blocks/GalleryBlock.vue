<script setup>
import { useSite } from '../../stores/site';
defineProps({ block: { type: Object, required: true } });
const site = useSite();
</script>

<template>
  <div class="gallery">
    <img v-for="(i, n) in block.images" :key="n" :src="site.media(i.src, 1000)" :alt="i.alt || ''" loading="lazy" />
  </div>
</template>

<style scoped>
.gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 11px; }
.gallery img { width: 100%; aspect-ratio: 4 / 5; object-fit: cover; }
</style>
