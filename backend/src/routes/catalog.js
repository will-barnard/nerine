const express = require('express');
const { pool, getSetting } = require('../db');
const catalog = require('../services/catalog');
const { requireUser } = require('../middleware/auth');

// Public: GET /catalog (storefront). Everything else is staff-only and checks
// sign-in per route, since this router mounts before the global requireUser.
const router = express.Router();

router.get('/catalog', async (_req, res, next) => {
  try {
    const data = await catalog.publicCatalog();
    if (!data) return res.status(404).json({ error: 'catalog not imported yet' });
    res.set('Cache-Control', 'public, max-age=30');
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Where to read the Squarespace snapshot from: the storefront container
// serves it, and both sit on the same compose network.
const SNAPSHOT_URL = process.env.STOREFRONT_SNAPSHOT_URL || 'http://storefront/content/site.json';

router.post('/products/import', requireUser, express.json({ limit: '5mb' }), async (req, res, next) => {
  try {
    let bundle = req.body && req.body.products ? req.body : null;
    if (!bundle) {
      const r = await fetch(SNAPSHOT_URL).catch(() => null);
      if (!r || !r.ok) {
        return res.status(502).json({ error: `couldn't read the storefront snapshot at ${SNAPSHOT_URL}${r ? ` (${r.status})` : ''}` });
      }
      bundle = await r.json();
    }
    if (bundle.sample) return res.status(400).json({ error: 'that snapshot is the hand-written sample; run tools/site-snapshot first' });
    const counts = await catalog.importFromSnapshot(bundle, { overwriteEdits: !!req.query.overwrite });
    res.json({ imported: counts });
  } catch (err) {
    next(err);
  }
});

router.get('/products', requireUser, async (_req, res, next) => {
  try {
    const { products, byProduct, catsOf, categories } = await catalog.loadAll({ includeHidden: true });
    res.json({
      categories,
      media: await getSetting('media_source', { mode: 'cdn', imageBase: '' }),
      products: products.map((p) => {
        const vs = byProduct.get(p.id) || [];
        const prices = vs.map((v) => v.sale_price || v.price);
        const limited = vs.filter((v) => v.stock !== null);
        return {
          id: p.id, slug: p.slug, title: p.title, visible: p.visible, purchasable: p.purchasable,
          fulfillment: p.fulfillment, image: p.images[0]?.src || null, categories: catsOf.get(p.id) || [],
          variantCount: vs.length, minPrice: prices.length ? Math.min(...prices) : null, maxPrice: prices.length ? Math.max(...prices) : null,
          // Stock only means something for variants that track it.
          stock: limited.length ? limited.reduce((s, v) => s + v.stock, 0) : null,
          soldOut: vs.length > 0 && vs.every((v) => v.stock === 0),
          updatedAt: p.updated_at,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/products/:id', requireUser, async (req, res, next) => {
  try {
    const p = await catalog.getProduct(req.params.id);
    if (!p) return res.status(404).json({ error: 'product not found' });
    res.json({ product: p });
  } catch (err) {
    next(err);
  }
});

router.post('/products', requireUser, express.json(), async (req, res, next) => {
  try {
    res.status(201).json({ product: await catalog.saveProduct(null, req.body || {}) });
  } catch (err) {
    next(err);
  }
});

router.put('/products/:id', requireUser, express.json(), async (req, res, next) => {
  try {
    res.json({ product: await catalog.saveProduct(Number(req.params.id), req.body || {}) });
  } catch (err) {
    next(err);
  }
});

// Deleting is for mistakes. Past orders keep their own copy of title/sku/price,
// so they're unaffected; to retire a product, hide it instead.
router.delete('/products/:id', requireUser, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM products WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.put('/categories', requireUser, express.json(), async (req, res, next) => {
  const client = await pool.connect();
  try {
    const list = Array.isArray(req.body?.categories) ? req.body.categories : null;
    if (!list) return res.status(400).json({ error: 'categories: [{slug, name, hidden}] required' });
    for (const c of list) {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(c.slug || '')) return res.status(400).json({ error: `bad slug: ${c.slug}` });
      if (!c.name?.trim()) return res.status(400).json({ error: `category ${c.slug} needs a name` });
    }
    await client.query('BEGIN');
    await client.query('DELETE FROM categories WHERE NOT (slug = ANY($1))', [list.map((c) => c.slug)]);
    for (const [i, c] of list.entries()) {
      await client.query(
        `INSERT INTO categories (slug, name, position, hidden) VALUES ($1, $2, $3, $4)
         ON CONFLICT (slug) DO UPDATE SET name = $2, position = $3, hidden = $4`,
        [c.slug, c.name.trim(), i, !!c.hidden]
      );
    }
    await client.query('COMMIT');
    res.json({ categories: (await pool.query('SELECT * FROM categories ORDER BY position')).rows });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

// Product order within a category (the shop's merchandising order).
router.put('/categories/:slug/order', requireUser, express.json(), async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
    for (const [i, id] of ids.entries()) {
      await pool.query('UPDATE product_categories SET position = $3 WHERE category = $1 AND product_id = $2', [req.params.slug, id, i]);
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
