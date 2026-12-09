<script setup>
import { computed } from 'vue';
import { useSite } from '../stores/site';
import TextBlock from './blocks/TextBlock.vue';
import ImageBlock from './blocks/ImageBlock.vue';
import ButtonBlock from './blocks/ButtonBlock.vue';
import AccordionBlock from './blocks/AccordionBlock.vue';
import FormBlock from './blocks/FormBlock.vue';
import SocialBlock from './blocks/SocialBlock.vue';
import LinkBlock from './blocks/LinkBlock.vue';
import GalleryBlock from './blocks/GalleryBlock.vue';

// One Squarespace "fluid engine" section, rebuilt with the same grid:
// 24 columns between two gutter columns on desktop, 8 on mobile, 11px gaps,
// desktop rows sized as a fraction of the container width. Each block keeps
// the exact grid-area it had on Squarespace for both breakpoints.

const props = defineProps({
  section: { type: Object, required: true },
  first: { type: Boolean, default: false },
  headerOffset: { type: Boolean, default: false },
});
const site = useSite();

const COMPONENTS = {
  text: TextBlock,
  image: ImageBlock,
  button: ButtonBlock,
  accordion: AccordionBlock,
  form: FormBlock,
  social: SocialBlock,
  link: LinkBlock,
  gallery: GalleryBlock,
};

const s = computed(() => props.section);
const height = computed(() => (s.value.height || 'section-height--small').replace('section-height--', ''));
const align = computed(() => (s.value.verticalAlign || 'vertical-alignment--middle').replace('vertical-alignment--', ''));

const sectionStyle = computed(() => {
  const g = s.value.grid || {};
  const style = {
    '--rows-m': `repeat(${g.mobileRows || 1}, minmax(24px, auto))`,
    '--rows-d': `repeat(${g.desktopRows || 1}, minmax(calc(var(--container-width) * ${g.scale || 0.0215}), auto))`,
    '--grid-gap': `${g.gap ?? 11}px`,
  };
  if (s.value.bg?.color && s.value.bg.color !== 'rgba(0, 0, 0, 0)') style.backgroundColor = s.value.bg.color;
  return style;
});

const bgImage = computed(() => (s.value.bg?.image ? site.media(s.value.bg.image, 2500) : null));
const overlay = computed(() => s.value.bg?.overlay || 0);

function blockStyle(b) {
  const a = b.area || {};
  // No mobile area means Squarespace auto-stacked it full width.
  return {
    '--area-d': a.desktop || 'auto / 2 / auto / 26',
    '--area-m': a.mobile || 'auto / 2 / auto / 10',
    '--z-d': a.z ?? 0,
    '--z-m': a.zMobile ?? a.z ?? 0,
  };
}
const renderable = computed(() => (s.value.blocks || []).filter((b) => COMPONENTS[b.type]));
</script>

<template>
  <section
    class="section"
    :class="[`h-${height}`, `v-${align}`, `theme-${s.theme || 'none'}`, { first, 'header-offset': headerOffset, 'has-bg': bgImage }]"
    :style="sectionStyle"
  >
    <div v-if="bgImage" class="bg">
      <img :src="bgImage" alt="" />
      <div v-if="overlay" class="overlay" :style="{ opacity: overlay }" />
    </div>
    <div class="content">
      <div class="fe">
        <div
          v-for="b in renderable"
          :key="b.id"
          class="fe-block"
          :class="[`fe-${b.type}`, b.valign && `valign-${b.valign}`]"
          :style="blockStyle(b)"
        >
          <component :is="COMPONENTS[b.type]" :block="b" />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.section {
  position: relative;
  display: flex;
  flex-direction: column;
  --container-width: min(var(--max-width), calc(100vw - var(--gutter) * 2));
}
/* Section heights and padding as Squarespace computes them (vh / vw). */
.section.h-small { min-height: 33vh; }
.section.h-medium { min-height: 66vh; }
.section.h-large { min-height: 100vh; }
.section.h-custom { min-height: 100vh; }
.section .content { position: relative; z-index: 1; flex: 1; display: flex; flex-direction: column; justify-content: center; padding: 3.3vw 0; }
.section.h-medium .content { padding: 6.6vw 0; }
.section.h-large .content, .section.h-custom .content { padding: 9.9vw 0; }
.section.h-custom .content { padding: 0; }
.section.v-top .content { justify-content: flex-start; }
.section.v-bottom .content { justify-content: flex-end; }
.section.header-offset { padding-top: var(--header-h); }

.bg { position: absolute; inset: 0; overflow: hidden; }
.bg img { width: 100%; height: 100%; object-fit: cover; }
.overlay { position: absolute; inset: 0; background: #000; }

.fe {
  display: grid;
  position: relative;
  --cols: 8;
  --side: calc(var(--gutter-mobile) - var(--grid-gap));
  --cell: calc((var(--max-width) - var(--grid-gap) * 7) / 8);
  grid-template-columns: minmax(var(--side), 1fr) repeat(8, minmax(0, var(--cell))) minmax(var(--side), 1fr);
  grid-template-rows: var(--rows-m);
  gap: var(--grid-gap);
  overflow-x: clip;
}
.fe-block { grid-area: var(--area-m); z-index: var(--z-m); position: relative; min-width: 0; display: flex; flex-direction: column; }
.fe-block > * { flex: none; }
.fe-block.fe-image > *, .fe-block.fe-gallery > * { flex: 1; }
.fe-block.valign-bottom { justify-content: flex-end; }
.fe-block.valign-middle { justify-content: center; }
/* Squarespace's "black" section theme: light text on a dark/photo background. */
.section.theme-black { color: #f0f0f0; }

@media (min-width: 768px) {
  .fe {
    --side: calc(var(--gutter) - var(--grid-gap));
    --cell: calc((var(--max-width) - var(--grid-gap) * 23) / 24);
    grid-template-columns: minmax(var(--side), 1fr) repeat(24, minmax(0, var(--cell))) minmax(var(--side), 1fr);
    grid-template-rows: var(--rows-d);
  }
  .fe-block { grid-area: var(--area-d); z-index: var(--z-d); }
}
</style>
