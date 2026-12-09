<script setup>
import { computed } from 'vue';
defineProps({ block: { type: Object, required: true } });
const isInternal = (h) => h && h.startsWith('/');
</script>

<template>
  <div class="wrap" :style="{ textAlign: block.align || 'left' }">
    <RouterLink v-if="isInternal(block.href)" :to="block.href" class="btn" :class="{ outline: block.variant !== 'primary' }">{{ block.text }}</RouterLink>
    <a v-else :href="block.href" class="btn" :class="{ outline: block.variant !== 'primary' }" target="_blank" rel="noopener">{{ block.text }}</a>
  </div>
</template>

<style scoped>
.wrap { height: 100%; display: flex; flex-direction: column; justify-content: center; }
</style>
