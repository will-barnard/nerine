<script setup>
// "Collection link" blocks in the footer: a plain link to a page.
defineProps({ block: { type: Object, required: true } });
</script>

<template>
  <p class="link"><RouterLink v-if="block.href?.startsWith('/')" :to="block.href" class="lg">{{ block.text }}</RouterLink><a v-else :href="block.href">{{ block.text }}</a></p>
</template>

<style scoped>
p { margin: 0; font-size: var(--p-lg); }
a { text-decoration: none; }
a:hover { text-decoration: underline; }
</style>
