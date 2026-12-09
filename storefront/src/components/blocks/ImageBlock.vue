<script setup>
import { computed } from 'vue';
import { useSite } from '../../stores/site';

// Fluid-engine image blocks fill their grid area; fit and focal point come
// from the live site's computed object-fit / object-position.
const props = defineProps({ block: { type: Object, required: true } });
const site = useSite();
const src = computed(() => site.media(props.block.src, 1500));
const internal = computed(() => props.block.href && props.block.href.startsWith('/'));
</script>

<template>
  <figure class="img">
    <component
      :is="block.href ? (internal ? 'RouterLink' : 'a') : 'div'"
      v-bind="block.href ? (internal ? { to: block.href } : { href: block.href, target: '_blank', rel: 'noopener' }) : {}"
      class="frame"
    >
      <img :src="src" :alt="block.alt || ''" loading="lazy" :style="{ objectFit: block.fit || 'cover', objectPosition: block.position || '50% 50%' }" />
    </component>
    <figcaption v-if="block.caption" class="rte" v-html="block.caption" />
  </figure>
</template>

<style scoped>
.img { margin: 0; height: 100%; display: flex; flex-direction: column; }
.frame { position: relative; flex: 1; min-height: 40px; display: block; }
.frame img { position: absolute; inset: 0; width: 100%; height: 100%; }
figcaption { margin-top: 8px; }
</style>
