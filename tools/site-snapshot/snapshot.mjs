#!/usr/bin/env node
// Snapshot nerinefloral.com (Squarespace) into the storefront.
//
//   cd tools/site-snapshot && npm install && npx playwright install chromium
//   npm run snapshot                   # content + download every image
//   npm run snapshot -- --no-media     # content only
//   npm run snapshot -- --serve-local  # also point the site at the downloaded images
//
// Writes storefront/public/content/site.json and storefront/public/media/**.
//
// Images: the download is the full archive (keep it; it's the only copy once
// Squarespace is cancelled) and makes local dev work offline. But media/ is
// gitignored, since ~250 photos don't belong in git, so a Beachhead build
// from git wouldn't have them. site.json therefore keeps serving images from
// Squarespace's CDN unless --serve-local is passed. Before cutover the media
// moves to permanent storage (brew-bucket) and site.json points there.
// Re-runnable: images already downloaded are skipped, so a re-run after the
// shop edits their site only pulls what's new.
//
// How it works: pages are rendered in headless Chromium and read with the same
// extractor (extract.js) that was checked against the live site; products,
// categories and checkout fields come from Squarespace's own ?format=json.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { extractPage, cleanHtml } from './extract.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ORIGIN = process.env.SNAPSHOT_ORIGIN || 'https://www.nerinefloral.com';
const OUT_DIR = path.resolve(HERE, '../../storefront/public');
const CONTENT_FILE = path.join(OUT_DIR, 'content/site.json');
const MEDIA_DIR = path.join(OUT_DIR, 'media');
const WITH_MEDIA = !process.argv.includes('--no-media');
const SERVE_LOCAL = process.argv.includes('--serve-local');
const MEDIA_WIDTH = 2500; // Squarespace resizes on request; originals can be 5000px+ / 10MB
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) nerine-site-snapshot';

const log = (...a) => console.log('[snapshot]', ...a);

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' } });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res.json();
}

async function sitemapPaths() {
  const res = await fetch(`${ORIGIN}/sitemap.xml`, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`sitemap: ${res.status}`);
  const xml = await res.text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
}

// Image keys are "<asset-uuid>/<filename>": the part after the site id in a
// Squarespace CDN URL. Everything in site.json refers to images by key.
let IMAGE_BASE = null;
function imageKey(url) {
  if (!url) return null;
  const m = String(url).match(/^(?:https?:)?\/\/images\.squarespace-cdn\.com\/content\/v1\/([^/]+)\/(.+?)(\?.*)?$/);
  if (!m) return url;
  IMAGE_BASE ||= `https://images.squarespace-cdn.com/content/v1/${m[1]}/`;
  return m[2];
}

function normalizeSections(sections, keys) {
  for (const s of sections) {
    if (s.bg?.image) keys.add((s.bg.image = imageKey(s.bg.image)));
    for (const b of s.blocks || []) {
      if (b.src && b.type === 'image') keys.add((b.src = imageKey(b.src)));
      for (const i of b.images || []) keys.add((i.src = imageKey(i.src)));
    }
  }
  return sections;
}

const productType = (t) => ({ 1: 'physical', 2: 'digital', 3: 'service', 4: 'gift_card' })[t] || 'physical';

async function main() {
  const started = Date.now();
  // CHROMIUM_PATH lets you reuse an existing Chrome instead of Playwright's download.
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, userAgent: UA });
  const keys = new Set();

  // --- pages ---------------------------------------------------------------
  const all = await sitemapPaths();
  const pagePaths = all.filter((p) => !p.startsWith('/shop/p/'));
  log(`${pagePaths.length} pages, ${all.length - pagePaths.length} products in sitemap`);

  const pages = {};
  let nav = null;
  let footer = null;
  for (const p of pagePaths) {
    await page.goto(ORIGIN + p, { waitUntil: 'networkidle' });
    const data = await page.evaluate(extractPage, { scope: 'main' });
    normalizeSections(data.sections, keys);
    if (!nav && data.nav.length) nav = data.nav;
    delete data.nav;
    pages[p] = data;
    if (!footer && data.headerVisible) {
      footer = normalizeSections((await page.evaluate(extractPage, { scope: 'footer' })).sections, keys);
    }
    const unknown = data.sections.flatMap((s) => s.blocks).filter((b) => b.type === 'unknown');
    log(`page ${p}: ${data.sections.length} sections${unknown.length ? `, ${unknown.length} unsupported block(s): ${unknown.map((b) => b.cls).join('; ')}` : ''}`);
  }

  // --- store ---------------------------------------------------------------
  const shop = await fetchJson(`${ORIGIN}/shop?format=json`);
  const website = shop.website || {};
  const categories = (shop.nestedCategories?.categories || []).map((c) => ({ id: c.id, slug: c.shortSlug, name: c.displayName }));
  const slugById = Object.fromEntries(categories.map((c) => [c.id, c.slug]));

  // Category pages in the sitemap that aren't in the category nav are hidden
  // (e.g. valentines-day-offerings between seasons).
  const categoryPaths = pagePaths.filter((p) => /^\/shop\/[^/]+$/.test(p)).map((p) => p.split('/')[2]);
  const hiddenCategories = categoryPaths.filter((s) => !categories.some((c) => c.slug === s));
  const categoryOrder = {};
  for (const slug of [...categories.map((c) => c.slug), ...hiddenCategories]) {
    const j = await fetchJson(`${ORIGIN}/shop/${slug}?format=json`);
    categoryOrder[slug] = (j.items || []).map((i) => i.urlId);
    for (const i of j.items || []) for (const id of i.categoryIds || []) slugById[id] ||= slug;
  }

  const forms = {};
  const formKey = (f) => (/shipping/i.test(f.name) ? 'shipping' : f.name === 'delivery/pickup x gifting information' ? 'local' : f.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'));

  const products = [];
  for (const p of shop.items || []) {
    let form;
    if (p.additionalFieldsForm) {
      form = formKey(p.additionalFieldsForm);
      forms[form] ||= {
        name: p.additionalFieldsForm.name,
        fields: (p.additionalFieldsForm.fields || []).map((f) => {
          const o = typeof f === 'string' ? JSON.parse(f) : f;
          return { type: o.type, title: o.title, description: o.description || undefined, placeholder: o.placeholder || undefined, required: !!o.required, options: o.options || undefined };
        }),
      };
    }
    const images = (p.items || []).map((i) => {
      const src = imageKey(i.assetUrl);
      keys.add(src);
      const f = i.mediaFocalPoint;
      return { src, size: i.originalSize || undefined, focal: f && (f.x !== 0.5 || f.y !== 0.5) ? [+f.x.toFixed(3), +f.y.toFixed(3)] : undefined };
    });
    products.push({
      id: p.id,
      slug: p.urlId,
      title: p.title,
      type: productType(p.productType),
      categories: (p.categoryIds || []).map((id) => slugById[id] || id),
      description: await page.evaluate(cleanHtml, p.excerpt || ''),
      body: (await page.evaluate(cleanHtml, p.body || '')) || undefined,
      images,
      options: p.variantOptionOrdering || [],
      variants: (p.variants || []).map((v) => ({
        sku: v.sku,
        options: v.attributes || {},
        price: v.price ?? Math.round(+(v.priceMoney?.value || 0) * 100),
        sale: v.onSale ? v.salePrice : undefined,
        stock: v.unlimited ? null : v.qtyInStock,
        image: v.mainImage ? imageKey(v.mainImage.assetUrl) : undefined,
      })),
      addButton: p.useCustomAddButtonText ? p.customAddButtonText : undefined,
      form,
      seo: p.seoData?.seoTitle || p.seoData?.seoDescription ? { title: p.seoData.seoTitle || undefined, desc: p.seoData.seoDescription || undefined } : undefined,
    });
  }
  log(`${products.length} products, ${categories.length} categories (+${hiddenCategories.length} hidden), ${Object.keys(forms).length} checkout forms`);

  await browser.close();

  const logo = imageKey(website.logoImageUrl);
  if (logo) keys.add(logo);

  // --- media ---------------------------------------------------------------
  let media = 'cdn';
  if (WITH_MEDIA) {
    const list = [...keys].filter((k) => k && !/^https?:/.test(k));
    let done = 0;
    let failed = 0;
    const queue = [...list];
    async function worker() {
      while (queue.length) {
        const key = queue.shift();
        const file = path.join(MEDIA_DIR, decodeURIComponent(key));
        try {
          await fs.access(file);
          done++;
          continue;
        } catch {
          /* not downloaded yet */
        }
        try {
          const res = await fetch(`${IMAGE_BASE}${key}?format=${MEDIA_WIDTH}w`, { headers: { 'user-agent': UA } });
          if (!res.ok) throw new Error(String(res.status));
          await fs.mkdir(path.dirname(file), { recursive: true });
          // Stream to disk rather than buffering whole images in memory.
          const tmp = `${file}.part`;
          const fh = await fs.open(tmp, 'w');
          for await (const chunk of res.body) await fh.write(chunk);
          await fh.close();
          await fs.rename(tmp, file);
          done++;
        } catch (e) {
          failed++;
          log(`image failed (${e.message}): ${key}`);
        }
        if ((done + failed) % 25 === 0) log(`images ${done + failed}/${list.length}`);
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker));
    log(`images: ${done} ok, ${failed} failed`);
    // Only point the site at local media when asked AND every image is
    // present; otherwise keep the CDN so nothing renders broken.
    if (SERVE_LOCAL && failed > 0) log('not switching to local media: some images failed');
    media = SERVE_LOCAL && failed === 0 ? 'local' : 'cdn';
  }

  const bundle = {
    extractedAt: new Date().toISOString(),
    source: ORIGIN,
    imageBase: IMAGE_BASE,
    media,
    site: {
      title: website.siteTitle,
      description: website.siteDescription || '',
      logo,
      social: (website.socialAccounts || []).map((s) => s.profileUrl),
      location: website.location,
      timeZone: website.timeZone,
    },
    nav: nav || [],
    categories: categories.map(({ slug, name }) => ({ slug, name })),
    hiddenCategories,
    categoryOrder,
    forms,
    pages,
    footer: footer || [],
    products,
  };
  await fs.mkdir(path.dirname(CONTENT_FILE), { recursive: true });
  await fs.writeFile(CONTENT_FILE, JSON.stringify(bundle, null, 1));
  log(`wrote ${path.relative(process.cwd(), CONTENT_FILE)} (${Math.round(JSON.stringify(bundle).length / 1024)} KB, media: ${media}) in ${Math.round((Date.now() - started) / 1000)}s`);
}

main().catch((err) => {
  console.error('[snapshot] failed:', err.message);
  process.exit(1);
});
