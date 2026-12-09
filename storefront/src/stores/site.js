import { defineStore } from 'pinia';

// Site content, as captured from the Squarespace site by tools/site-snapshot.
//
// Phase 1 reads a static snapshot (public/content/site.json) so the copy
// needs nothing from the backend to render. When content editing moves into
// petal hq this store switches to `/api/site` — the shape stays the same, so
// it's the only file that changes.

const SQSP_PREFIX = /^https?:\/\/images\.squarespace-cdn\.com\/content\/v1\/[^/]+\//;

export const useSite = defineStore('site', {
  state: () => ({ data: null, error: '' }),
  getters: {
    ready: (s) => !!s.data,
    site: (s) => s.data?.site || {},
    categories: (s) => s.data?.categories || [],
    products: (s) => s.data?.products || [],
  },
  actions: {
    async load() {
      if (this.data) return;
      try {
        const res = await fetch('/content/site.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error(`content ${res.status}`);
        this.data = await res.json();
      } catch (e) {
        this.error = e.message;
      }
    },

    page(path) {
      const pages = this.data?.pages || {};
      return pages[path] || (path === '/' ? pages['/home'] : null) || null;
    },

    product(slug) {
      return this.products.find((p) => p.slug === slug) || null;
    },

    // Products in a category, in the order the shop arranged them. '/shop'
    // with no category lists every visible product in store order.
    productsIn(category) {
      if (!category) return this.products.filter((p) => !p.hidden);
      const order = this.data?.categoryOrder?.[category];
      if (order?.length) return order.map((slug) => this.product(slug)).filter(Boolean);
      return this.products.filter((p) => p.categories.includes(category));
    },

    // Image URL for a content key ("<uuid>/<file>") or a full Squarespace URL.
    // Once the snapshot has downloaded media, images come from /media; until
    // then they're served from Squarespace's CDN so staging still looks right.
    media(src, width = 1500) {
      if (!src) return '';
      const key = src.replace(SQSP_PREFIX, '');
      if (/^https?:/.test(key)) return key;
      if (this.data?.media === 'local') return `/media/${decodeURIComponent(key)}`;
      return `${this.data?.imageBase || ''}${key}?format=${width}w`;
    },
  },
});

export function priceRange(product) {
  const prices = product.variants.map((v) => (v.sale ? v.sale : v.price)).filter((p) => p > 0);
  if (!prices.length) return { min: 0, max: 0 };
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

export const money = (cents) => `$${(cents / 100).toFixed(2)}`;
