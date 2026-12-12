// Product catalog: import from the Squarespace snapshot, read for the
// storefront, edit from petal hq.

const { pool, getSetting } = require('../db');

// Squarespace's product order form had two fields that only existed to work
// around its checkout: a free-text "delivery/pickup" box and a required
// checkbox telling shoppers to pick "shipping" so a delivery fee got added.
// Our checkout asks for method, date and address itself, so the import drops
// them and keeps what's genuinely per-item (gift note, order notes).
function cleanOrderForm(form) {
  if (!form) return form;
  const fields = (form.fields || []).filter(
    (f) => !(f.type === 'checkbox' && /shipping/i.test((f.options || []).join(' '))) && !/^delivery\s*\/\s*pickup$/i.test(f.title || '')
  );
  return { ...form, fields };
}

// Heuristics for the first import only; every value is editable afterwards.
function guessFulfillment(p) {
  if (p.type === 'gift_card') return 'digital';
  if (p.form === 'shipping' || /shipping/i.test(p.title)) return 'shippable';
  if ((p.categories || []).some((c) => ['merch', 'vessels'].includes(c))) return 'shippable';
  return 'local';
}

function guessPurchasable(p) {
  // Recurring billing isn't built yet (phase 4); a one-off charge for "The
  // Subscription" would be wrong, so it stays visible but not buyable online.
  if (/subscription/i.test(p.title)) {
    return { purchasable: false, note: 'subscriptions are set up with the shop directly for now. email hello@nerinefloral.com to start one.' };
  }
  return { purchasable: true, note: '' };
}

// Import (or re-import) the catalog from a site.json bundle. Products are
// matched by slug; a plain re-import only adds new products (see below), and
// --overwrite resets existing products (copy, prices, stock) to the snapshot.
async function importFromSnapshot(bundle, { overwriteEdits = false } = {}) {
  const client = await pool.connect();
  const counts = { categories: 0, products: 0, variants: 0, created: 0, updated: 0 };
  try {
    await client.query('BEGIN');

    const hidden = new Set(bundle.hiddenCategories || []);
    const cats = [...(bundle.categories || []), ...[...hidden].map((slug) => ({ slug, name: slug.replace(/-/g, ' ') }))];
    for (const [i, c] of cats.entries()) {
      await client.query(
        `INSERT INTO categories (slug, name, position, hidden) VALUES ($1, $2, $3, $4)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, position = EXCLUDED.position, hidden = EXCLUDED.hidden`,
        [c.slug, c.name, i, hidden.has(c.slug)]
      );
      counts.categories++;
    }

    const forms = {};
    for (const [k, f] of Object.entries(bundle.forms || {})) forms[k] = cleanOrderForm(f);
    await client.query(
      `INSERT INTO settings (key, value) VALUES ('order_forms', $1::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [JSON.stringify(forms)]
    );

    // Where product photos come from. Imported photos keep pointing at
    // Squarespace's CDN until they're copied into brew-bucket
    // (npm run media:upload) and the mode is switched to 'bucket' in settings;
    // re-importing never flips the mode back.
    if (bundle.imageBase) {
      await client.query(
        `INSERT INTO settings (key, value) VALUES ('media_source', jsonb_build_object('mode', 'cdn', 'imageBase', $1::text))
         ON CONFLICT (key) DO UPDATE SET value = settings.value || jsonb_build_object('imageBase', $1::text)`,
        [bundle.imageBase]
      );
    }

    const order = bundle.categoryOrder || {};
    for (const p of bundle.products || []) {
      const existing = await client.query('SELECT id FROM products WHERE slug = $1', [p.slug]);
      const { purchasable, note } = guessPurchasable(p);
      const values = [
        p.slug, p.title, p.description || '', p.body || '', guessFulfillment(p), purchasable, note,
        JSON.stringify(p.options || []), JSON.stringify(p.images || []), p.form || null,
        p.seo ? JSON.stringify(p.seo) : null, p.id || null,
      ];
      let id;
      if (existing.rows.length) {
        // Once a product exists, petal hq owns it: a plain re-import only adds
        // products that are new on the snapshot. "overwrite" resets everything
        // (copy, prices, stock, fulfillment) to the snapshot.
        if (!overwriteEdits) {
          counts.skipped = (counts.skipped || 0) + 1;
          continue;
        }
        id = existing.rows[0].id;
        await client.query(
          `UPDATE products SET title = $2, description = $3, body = $4, fulfillment = $5, purchasable = $6,
             not_purchasable_note = $7, options = $8, images = $9, order_form = $10, seo = $11, source_id = $12,
             updated_at = now()
           WHERE slug = $1`,
          values
        );
        counts.updated++;
      } else {
        const ins = await client.query(
          `INSERT INTO products (slug, title, description, body, fulfillment, purchasable, not_purchasable_note,
             options, images, order_form, seo, source_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
          values
        );
        id = ins.rows[0].id;
        counts.created++;
      }

      await client.query('DELETE FROM product_categories WHERE product_id = $1', [id]);
      for (const c of p.categories || []) {
        const pos = (order[c] || []).indexOf(p.slug);
        await client.query(
          `INSERT INTO product_categories (product_id, category, position) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [id, c, pos < 0 ? 999 : pos]
        );
      }

      for (const [i, v] of (p.variants || []).entries()) {
        await client.query(
          `INSERT INTO product_variants (product_id, sku, options, price, sale_price, stock, image, position)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (sku) DO UPDATE SET product_id = EXCLUDED.product_id, options = EXCLUDED.options,
             price = EXCLUDED.price, sale_price = EXCLUDED.sale_price, image = EXCLUDED.image, position = EXCLUDED.position,
             stock = EXCLUDED.stock`,
          [id, v.sku, JSON.stringify(v.options || {}), v.price, v.sale || null, v.stock, v.image || null, i]
        );
        counts.variants++;
      }
      counts.products++;
    }
    await client.query('COMMIT');
    return counts;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function loadAll({ includeHidden = false } = {}) {
  const [products, variants, cats, pc] = await Promise.all([
    pool.query(`SELECT * FROM products ${includeHidden ? '' : 'WHERE visible'} ORDER BY id`),
    pool.query('SELECT * FROM product_variants ORDER BY product_id, position, id'),
    pool.query('SELECT * FROM categories ORDER BY position, slug'),
    pool.query('SELECT * FROM product_categories ORDER BY category, position, product_id'),
  ]);
  const byProduct = new Map();
  for (const v of variants.rows) {
    if (!byProduct.has(v.product_id)) byProduct.set(v.product_id, []);
    byProduct.get(v.product_id).push(v);
  }
  const catsOf = new Map();
  for (const r of pc.rows) {
    if (!catsOf.has(r.product_id)) catsOf.set(r.product_id, []);
    catsOf.get(r.product_id).push(r.category);
  }
  return { products: products.rows, byProduct, catsOf, categories: cats.rows, productCategories: pc.rows };
}

// Same shape the storefront already reads from site.json, so swapping the
// source is a one-line change there.
function toStorefront(p, variants, categories) {
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    type: p.fulfillment === 'digital' ? 'gift_card' : 'physical',
    fulfillment: p.fulfillment,
    purchasable: p.purchasable,
    notPurchasableNote: p.not_purchasable_note || undefined,
    categories,
    description: p.description,
    body: p.body || undefined,
    images: p.images,
    options: p.options,
    variants: (variants || []).map((v) => ({
      sku: v.sku,
      options: v.options,
      price: v.price,
      sale: v.sale_price || undefined,
      stock: v.stock,
      image: v.image || undefined,
    })),
    form: p.order_form || undefined,
    seo: p.seo || undefined,
  };
}

async function publicCatalog() {
  const { products, byProduct, catsOf, categories, productCategories } = await loadAll();
  if (!products.length) return null; // not imported yet: storefront falls back to site.json
  const visibleIds = new Set(products.map((p) => p.id));
  const slugById = new Map(products.map((p) => [p.id, p.slug]));
  const categoryOrder = {};
  for (const r of productCategories) {
    if (!visibleIds.has(r.product_id)) continue;
    (categoryOrder[r.category] ||= []).push(slugById.get(r.product_id));
  }
  const media = await getSetting('media_source', { mode: 'cdn', imageBase: '' });
  return {
    media: media.mode,
    imageBase: media.imageBase,
    categories: categories.filter((c) => !c.hidden).map((c) => ({ slug: c.slug, name: c.name })),
    hiddenCategories: categories.filter((c) => c.hidden).map((c) => c.slug),
    categoryOrder,
    forms: await getSetting('order_forms', {}),
    products: products.map((p) => toStorefront(p, byProduct.get(p.id), catsOf.get(p.id) || [])),
  };
}

async function getProduct(id) {
  const { rows } = await pool.query('SELECT * FROM products WHERE id = $1', [id]);
  if (!rows.length) return null;
  const [variants, cats] = await Promise.all([
    pool.query('SELECT * FROM product_variants WHERE product_id = $1 ORDER BY position, id', [id]),
    pool.query('SELECT category FROM product_categories WHERE product_id = $1 ORDER BY category', [id]),
  ]);
  return { ...rows[0], variants: variants.rows, categories: cats.rows.map((r) => r.category) };
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,120}$/i;

// Full replace of one product from the editor: fields, categories and the
// variant table (variants matched by sku; missing ones are removed).
async function saveProduct(id, input) {
  const err = (m) => Object.assign(new Error(m), { status: 400 });
  if (!input.title?.trim()) throw err('title is required');
  if (!SLUG_RE.test(input.slug || '')) throw err('slug may only contain letters, numbers and dashes');
  if (!['local', 'shippable', 'digital'].includes(input.fulfillment)) throw err('fulfillment must be local, shippable or digital');
  const options = Array.isArray(input.options) ? input.options.map(String).filter(Boolean) : [];
  const variants = Array.isArray(input.variants) ? input.variants : [];
  if (!variants.length) throw err('a product needs at least one variant');
  const skus = new Set();
  for (const v of variants) {
    if (!v.sku?.trim()) throw err('every variant needs a sku');
    if (skus.has(v.sku)) throw err(`duplicate sku ${v.sku}`);
    skus.add(v.sku);
    if (!Number.isInteger(v.price) || v.price < 0) throw err(`price for ${v.sku} must be a whole number of cents`);
    if (v.stock != null && (!Number.isInteger(v.stock) || v.stock < 0)) throw err(`stock for ${v.sku} must be empty (unlimited) or 0+`);
    for (const o of options) if (!v.options?.[o]) throw err(`variant ${v.sku} has no value for "${o}"`);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const values = [
      input.slug, input.title.trim(), input.description || '', input.body || '', input.fulfillment,
      input.purchasable !== false, input.not_purchasable_note || '', input.visible !== false,
      JSON.stringify(options), JSON.stringify(input.images || []), input.order_form || null,
    ];
    if (id) {
      const r = await client.query(
        `UPDATE products SET slug = $1, title = $2, description = $3, body = $4, fulfillment = $5, purchasable = $6,
           not_purchasable_note = $7, visible = $8, options = $9, images = $10, order_form = $11, updated_at = now()
         WHERE id = $12 RETURNING id`,
        [...values, id]
      );
      if (!r.rowCount) throw Object.assign(new Error('product not found'), { status: 404 });
    } else {
      const r = await client.query(
        `INSERT INTO products (slug, title, description, body, fulfillment, purchasable, not_purchasable_note, visible,
           options, images, order_form) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        values
      );
      id = r.rows[0].id;
    }

    await client.query('DELETE FROM product_categories WHERE product_id = $1 AND NOT (category = ANY($2))', [id, input.categories || []]);
    for (const c of input.categories || []) {
      await client.query(
        `INSERT INTO product_categories (product_id, category, position)
         VALUES ($1, $2, COALESCE((SELECT max(position) + 1 FROM product_categories WHERE category = $2), 0))
         ON CONFLICT DO NOTHING`,
        [id, c]
      );
    }

    await client.query('DELETE FROM product_variants WHERE product_id = $1 AND NOT (sku = ANY($2))', [id, [...skus]]);
    for (const [i, v] of variants.entries()) {
      const r = await client.query(
        `INSERT INTO product_variants (product_id, sku, options, price, sale_price, stock, image, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (sku) DO UPDATE SET options = EXCLUDED.options, price = EXCLUDED.price,
           sale_price = EXCLUDED.sale_price, stock = EXCLUDED.stock, image = EXCLUDED.image, position = EXCLUDED.position
         WHERE product_variants.product_id = EXCLUDED.product_id
         RETURNING id`,
        [id, v.sku.trim(), JSON.stringify(v.options || {}), v.price, v.sale_price || null, v.stock ?? null, v.image || null, i]
      );
      if (!r.rowCount) throw err(`sku ${v.sku} already belongs to another product`);
    }
    await client.query('COMMIT');
    return getProduct(id);
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.code === '23505' && /slug/.test(e.detail || e.message)) throw err('another product already uses that slug');
    if (e.code === '23503') throw err('unknown category');
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { importFromSnapshot, publicCatalog, loadAll, getProduct, saveProduct, cleanOrderForm, toStorefront };
