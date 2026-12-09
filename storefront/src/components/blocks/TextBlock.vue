<script setup>
import { useInternalLinks } from './useInternalLinks';

// Text and code blocks. Content is the cleaned HTML captured by the snapshot
// (tags whitelisted there), so v-html is rendering our own data.
defineProps({ block: { type: Object, required: true } });
const onClick = useInternalLinks();
</script>

<template>
  <div class="rte" :class="{ 'code-links': block.code }" @click="onClick" v-html="block.html" />
</template>

<style scoped>
/* The homepage's link blocks are code blocks styled with a ● marker. */
.code-links :deep(a) { text-decoration: none; font-size: 14.4px; }
.code-links :deep(a)::before { content: '●'; font-size: 0.75em; margin-right: 0.5em; vertical-align: 0.1em; }
.code-links :deep(a:hover) { text-decoration: underline; }
</style>
