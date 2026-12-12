import { defineStore } from 'pinia';

// Site content, as captured from the Squarespace site by tools/site-snapshot.
//
// Pages and copy still come from the static snapshot (public/content/site.json)
// until content editing moves into petal hq. The shop — products, prices,
// stock, categories — comes from the backend (/api/catalog) once the catalog
// has been imported there, in the same shape, overlaid on the snapshot. If the
// API is down or not imported yet, the snapshot's shop still renders, so the
// site never goes blank; checkout re-prices everything server-side anyway.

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
        const [content, catalog] = await Promise.all([
          fetch('/content/site.json', { cache: 'no-cache' }).then((r) => {
            if (!r.ok) throw new Error(`content ${r.status}`);
            return r.json();
          }),
          fetch('/api/catalog').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ]);
        this.data = catalog ? { ...content, ...catalog, live: true } : content;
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
    // Photos uploaded in petal hq ("uploads/…") always come from our storage
    // via /api/media; 'bucket' mode serves the archived Squarespace photos
    // from there too, once they've been copied over.
    media(src, width = 1500) {
      if (!src) return '';
      const key = src.replace(SQSP_PREFIX, '');
      if (/^https?:/.test(key)) return key;
      if (key.startsWith('uploads/')) return `/api/media/${key}`;
      if (this.data?.media === 'bucket') return `/api/media/sqsp/${key}`;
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
