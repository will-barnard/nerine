// Checkout: price a cart from the database (never from the browser), check the
// fulfillment choice against the shop's calendar and zones, write a pending
// order, and hand off to Stripe. The webhook (or fake mode) marks it paid.

const { pool } = require('../db');
const fulfillment = require('./fulfillment');
const payments = require('./payments');

const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);

// lines: [{sku, qty, fields}] → priced items + subtotal + fulfillment kinds
async function priceCart(lines) {
  if (!Array.isArray(lines) || !lines.length) throw bad('your cart is empty');
  if (lines.length > 50) throw bad('too many items in one order');
  const skus = [...new Set(lines.map((l) => String(l.sku || '')))];
  const { rows } = await pool.query(
    `SELECT v.sku, v.options, v.price, v.sale_price, v.stock, p.id AS product_id, p.slug, p.title,
            p.fulfillment, p.purchasable, p.visible
       FROM product_variants v JOIN products p ON p.id = v.product_id
      WHERE v.sku = ANY($1)`,
    [skus]
  );
  const bySku = new Map(rows.map((r) => [r.sku, r]));
  const wanted = new Map(); // sku → total qty, for stock checks across split lines
  const items = lines.map((l) => {
    const v = bySku.get(String(l.sku));
    if (!v || !v.visible) throw bad('an item in your cart is no longer available. please remove it and try again.');
    if (!v.purchasable) throw bad(`${v.title.toLowerCase()} can't be ordered online.`);
    const qty = Number(l.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 50) throw bad('invalid quantity');
    wanted.set(v.sku, (wanted.get(v.sku) || 0) + qty);
    const fields = {};
    for (const [k, val] of Object.entries(l.fields || {}).slice(0, 10)) {
      if (typeof val === 'string' && val.trim()) fields[str(k, 100)] = str(val, 1000);
    }
    return {
      sku: v.sku, productId: v.product_id, slug: v.slug, title: v.title, options: v.options,
      unit: v.sale_price || v.price, qty, fields, fulfillment: v.fulfillment,
    };
  });
  for (const [sku, qty] of wanted) {
    const v = bySku.get(sku);
    if (v.stock !== null && v.stock < qty) {
      throw bad(v.stock === 0 ? `${v.title.toLowerCase()} is sold out.` : `only ${v.stock} of ${v.title.toLowerCase()} left.`);
    }
  }
  const subtotal = items.reduce((s, i) => s + i.unit * i.qty, 0);
  return { items, subtotal, kinds: [...new Set(items.map((i) => i.fulfillment))] };
}

// Validate method/date/location/address and work out fees.
async function quote({ lines, method, date, location, recipient }) {
  const cart = await priceCart(lines);
  const cfg = await fulfillment.loadConfig();
  const allowed = fulfillment.allowedMethods(cart.kinds, cfg);
  if (!allowed.includes(method)) {
    throw bad(method === 'shipping' ? 'fresh flowers can\'t be shipped. choose pickup or delivery.' : 'that fulfillment option isn\'t available for this order.');
  }
  const fees = [];
  const out = { ...cart, method, date: null, location: null, zone: null, fees };

  if (method === 'pickup' || method === 'delivery') {
    if (!fulfillment.datesFor(method, cfg).includes(date)) throw bad(`that ${method} date isn't available. please pick another.`);
    out.date = date;
  }
  if (method === 'pickup') {
    const loc = cfg.locations.find((l) => l.enabled && l.id === location);
    if (!loc) throw bad('choose a pickup location');
    out.location = loc.id;
  }
  if (method === 'delivery') {
    const zone = fulfillment.zoneForZip(cfg.zones, recipient?.zip);
    if (!zone) throw bad('we don\'t deliver to that zip code yet. choose pickup, or email us about a custom delivery.');
    if (zone.min_order && cart.subtotal < zone.min_order) throw bad(`delivery to ${zone.name} needs an order of at least $${(zone.min_order / 100).toFixed(0)}.`);
    out.zone = zone.id;
    fees.push({ name: `local delivery (${zone.name})`, amount: Number(zone.fee) || 0 });
  }
  if (method === 'shipping') fees.push({ name: 'shipping', amount: Number(cfg.shipping.flat_rate) || 0 });
  out.total = cart.subtotal + fees.reduce((s, f) => s + f.amount, 0);
  return out;
}

function cleanRecipient(r, method) {
  if (method !== 'delivery' && method !== 'shipping') return null;
  const rec = {
    name: str(r?.name, 120), phone: str(r?.phone, 40), address1: str(r?.address1, 200), address2: str(r?.address2, 200),
    city: str(r?.city, 100), state: str(r?.state, 40), zip: str(r?.zip, 10),
  };
  for (const k of ['name', 'address1', 'city', 'zip']) if (!rec[k]) throw bad(`recipient ${k === 'address1' ? 'address' : k} is required`);
  if (method === 'delivery' && !rec.phone) throw bad('a recipient phone number is required for delivery');
  return rec;
}

async function startCheckout(body, { successUrl, cancelUrl }) {
  const customer = { name: str(body.customer?.name, 120), email: str(body.customer?.email, 200).toLowerCase(), phone: str(body.customer?.phone, 40) };
  if (!customer.name) throw bad('your name is required');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customer.email)) throw bad('a valid email is required');
  const recipient = cleanRecipient(body.recipient, body.method);
  const q = await quote({ lines: body.lines, method: body.method, date: body.date, location: body.location, recipient });
  payments.mode(); // fail before writing anything if payments aren't configured

  const client = await pool.connect();
  let order;
  try {
    await client.query('BEGIN');
    const num = await client.query("SELECT nextval('web_order_number')::text AS n");
    const orderId = num.rows[0].n;
    const fee = q.fees.reduce((s, f) => s + f.amount, 0);
    const ins = await client.query(
      `INSERT INTO orders (order_id, source, email, financial_status, fulfillment_status, created_at, currency,
         subtotal, shipping, taxes, total, status, fulfillment_method, fulfillment_date, pickup_location,
         customer_name, customer_phone, billing_name, recipient, delivery_zone, order_note, job_status,
         shipping_name, shipping_address1, shipping_address2, shipping_city, shipping_province, shipping_zip, shipping_phone)
       VALUES ($1, 'web', $2, 'pending', 'pending', now(), 'USD', $3, $4, 0, $5, 'pending', $6, $7, $8, $9, $10, $9,
         $11, $12, $13, 'new', $14, $15, $16, $17, $18, $19, $20)
       RETURNING *`,
      [
        orderId, customer.email, q.subtotal / 100, fee / 100, q.total / 100, q.method, q.date, q.location,
        customer.name, customer.phone, recipient ? JSON.stringify(recipient) : null, q.zone, str(body.note, 2000),
        recipient?.name || customer.name, recipient?.address1 || '', recipient?.address2 || '', recipient?.city || '',
        recipient?.state || '', recipient?.zip || '', recipient?.phone || customer.phone,
      ]
    );
    order = ins.rows[0];
    for (const [i, it] of q.items.entries()) {
      await client.query(
        `INSERT INTO order_items (order_id, line_no, quantity, name, price, sku, variant, fulfillment_status, product_slug, options, fields)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8, $9, $10)`,
        [orderId, i + 1, it.qty, it.title, it.unit / 100, it.sku, Object.values(it.options || {}).join(' / '), it.slug,
          JSON.stringify(it.options || {}), Object.keys(it.fields).length ? JSON.stringify(it.fields) : null]
      );
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }

  const session = await payments.createSession({ order, items: q.items, fees: q.fees, customerEmail: customer.email, successUrl, cancelUrl });
  await pool.query('UPDATE orders SET stripe_session_id = $1 WHERE order_id = $2', [session.id, order.order_id]);
  if (session.fake) await markPaid(session.id, { amountTotal: q.total, tax: 0, paymentIntent: null });
  return { url: session.url, orderId: order.order_id };
}

// Idempotent: Stripe retries webhooks, and success can arrive more than once.
async function markPaid(sessionId, { amountTotal, tax, paymentIntent }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      "SELECT order_id, status FROM orders WHERE stripe_session_id = $1 FOR UPDATE",
      [sessionId]
    );
    if (!rows.length || rows[0].status === 'paid') {
      await client.query('ROLLBACK');
      return rows[0] || null;
    }
    const orderId = rows[0].order_id;
    await client.query(
      `UPDATE orders SET status = 'paid', financial_status = 'paid', paid_at = now(), stripe_payment_intent = $2,
         taxes = $3, total = $4 WHERE order_id = $1`,
      [orderId, paymentIntent, (tax || 0) / 100, amountTotal / 100]
    );
    // Stock is taken at payment, not at checkout start, so abandoned checkouts
    // never hold inventory. The price of that: two people can pay for the last
    // one at the same moment; the floor at 0 keeps the count sane and the
    // order board shows both, which at this shop's volume a person can resolve.
    await client.query(
      `UPDATE product_variants v SET stock = GREATEST(v.stock - i.quantity, 0)
         FROM order_items i WHERE i.order_id = $1 AND i.sku = v.sku AND v.stock IS NOT NULL`,
      [orderId]
    );
    await client.query('COMMIT');
    return { order_id: orderId, status: 'paid' };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function markClosed(sessionId, status) {
  await pool.query(
    "UPDATE orders SET status = $2, financial_status = $2 WHERE stripe_session_id = $1 AND status = 'pending'",
    [sessionId, status]
  );
}

// What the success page may show: enough to reassure, nothing private.
async function publicStatus(sessionId) {
  const { rows } = await pool.query(
    `SELECT order_id, status, fulfillment_method, fulfillment_date, pickup_location, total
       FROM orders WHERE stripe_session_id = $1`,
    [sessionId]
  );
  return rows[0] || null;
}

module.exports = { priceCart, quote, startCheckout, markPaid, markClosed, publicStatus };
