<script setup>
import { ref } from 'vue';
import { useInternalLinks } from './useInternalLinks';

defineProps({ block: { type: Object, required: true } });
const open = ref(new Set());
const toggle = (i) => {
  const s = new Set(open.value);
  s.has(i) ? s.delete(i) : s.add(i);
  open.value = s;
};
const onClick = useInternalLinks();
</script>

<template>
  <div class="acc">
    <div v-for="(it, i) in block.items" :key="i" class="item" :class="{ open: open.has(i) }">
      <button class="head" :aria-expanded="open.has(i)" @click="toggle(i)">
        <span>{{ it.title }}</span>
        <svg class="chev" viewBox="0 0 16 10" width="15" height="9" aria-hidden="true"><path d="M1 1l7 7 7-7" fill="none" stroke="currentColor" stroke-width="1" /></svg>
      </button>
      <div class="body" :hidden="!open.has(i)">
        <div class="rte" @click="onClick" v-html="it.html" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.acc { border-top: 1px solid var(--rule); }
.item { border-bottom: 1px solid var(--rule); }
.head {
  width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 12px;
  background: none; border: 0; padding: 15px 0; cursor: pointer; text-align: left; font-size: 12px;
}
.chev { flex: none; transition: transform 0.2s; }
.open .chev { transform: rotate(180deg); }
.body { padding: 0 0 15px; }
.body .rte { font-size: var(--p-sm); }
.body .rte :deep(p) { margin: 12px 0; }
</style>
