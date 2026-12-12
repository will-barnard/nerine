// Imports a Squarespace "orders" CSV export.
//
// Format quirks this handles:
// - One row per line item. Only the first row of an order carries order-level
//   fields (status, totals, addresses); the following rows for the same
//   Order ID have those columns blank.
// - Phone numbers are prefixed with an apostrophe (spreadsheet text guard).
// - Timestamps look like "2026-12-07 16:30:45 -0600", which Postgres parses as-is.
//
// Re-importing is safe: orders upsert on order_id and their line items are
// replaced, so a newer export just refreshes statuses.

const { pool } = require('../db');
const { parseCsvObjects } = require('./csv');

const REQUIRED = ['Order ID', 'Email', 'Created at', 'Lineitem name'];

const money = (v) => {
  const n = Number(String(v || '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const ts = (v) => (v && v.trim() ? v.trim() : null);
const phone = (v) => String(v || '').replace(/^'/, '').trim();

function buildOrders(records) {
  const orders = new Map();
  for (const r of records) {
    const id = String(r['Order ID'] || '').trim();
    if (!id) continue;
    let o = orders.get(id);
    if (!o) {
      o = {
        order_id: id,
        email: (r['Email'] || '').trim(),
        financial_status: r['Financial Status'] || '',
        fulfillment_status: r['Fulfillment Status'] || '',
        created_at: ts(r['Created at']),
        paid_at: ts(r['Paid at']),
        fulfilled_at: ts(r['Fulfilled at']),
        cancelled_at: ts(r['Cancelled at']),
        currency: r['Currency'] || 'USD',
        subtotal: money(r['Subtotal']),
        shipping: money(r['Shipping']),
        taxes: money(r['Taxes']),
        amount_refunded: money(r['Amount Refunded']),
        total: money(r['Total']),
        discount_code: r['Discount Code'] || '',
        discount_amount: money(r['Discount Amount']),
        shipping_method: r['Shipping Method'] || '',
        billing_name: r['Billing Name'] || '',
        billing_phone: phone(r['Billing Phone']),
        shipping_name: r['Shipping Name'] || '',
        shipping_address1: r['Shipping Address1'] || '',
        shipping_address2: r['Shipping Address2'] || '',
        shipping_city: r['Shipping City'] || '',
        shipping_zip: r['Shipping Zip'] || '',
        shipping_province: r['Shipping Province'] || '',
        shipping_country: r['Shipping Country'] || '',
        shipping_phone: phone(r['Shipping Phone']),
        private_notes: r['Private Notes'] || '',
        gift_note: r['Checkout Form: Gift Note'] || '',
        raw: r,
        items: [],
      };
      orders.set(id, o);
    }
    o.items.push({
      order_id: id,
      line_no: o.items.length + 1,
      quantity: parseInt(r['Lineitem quantity'], 10) || 1,
      name: (r['Lineitem name'] || '').trim(),
      price: money(r['Lineitem price']),
      sku: r['Lineitem sku'] || '',
      variant: r['Lineitem variant'] || '',
      fulfillment_status: r['Lineitem fulfillment status'] || '',
    });
  }
  return [...orders.values()];
}

async function importOrdersCsv(text, { filename = '', userId = null } = {}) {
  const { header, records } = parseCsvObjects(text);
  const missing = REQUIRED.filter((h) => !header.includes(h));
  if (missing.length) {
    const err = new Error(
      `This doesn't look like a Squarespace orders export — missing column(s): ${missing.join(', ')}`
    );
    err.status = 400;
    throw err;
  }
  const orders = buildOrders(records);
  if (!orders.length) {
    const err = new Error('The file has a header but no orders');
    err.status = 400;
    throw err;
  }
  const items = orders.flatMap((o) => o.items);
  const dataAsOf = orders.reduce((max, o) => {
    const t = o.created_at ? Date.parse(o.created_at.replace(' ', 'T').replace(/ ([+-]\d{2})(\d{2})$/, '$1:$2')) : 0;
    return t > max ? t : max;
  }, 0);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT order_id FROM orders WHERE order_id = ANY($1)', [
      orders.map((o) => o.order_id),
    ]);
    const newOrders = orders.length - existing.rowCount;

    const imp = await client.query(
      `INSERT INTO imports (filename, row_count, order_count, new_orders, data_as_of, imported_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [filename, records.length, orders.length, newOrders, dataAsOf ? new Date(dataAsOf) : null, userId]
    );
    const importId = imp.rows[0].id;

    // Bulk upsert through jsonb_to_recordset: two statements for ~2k orders
    // instead of one round trip per row.
    const orderRows = orders.map(({ items: _i, ...o }) => ({ ...o, import_id: importId }));
    await client.query(
      `INSERT INTO orders (
         order_id, email, financial_status, fulfillment_status, created_at, paid_at, fulfilled_at,
         cancelled_at, currency, subtotal, shipping, taxes, amount_refunded, total, discount_code,
         discount_amount, shipping_method, billing_name, billing_phone, shipping_name,
         shipping_address1, shipping_address2, shipping_city, shipping_zip, shipping_province,
         shipping_country, shipping_phone, private_notes, gift_note, raw, import_id, updated_at, job_status)
       SELECT order_id, email, financial_status, fulfillment_status, created_at, paid_at, fulfilled_at,
         cancelled_at, currency, subtotal, shipping, taxes, amount_refunded, total, discount_code,
         discount_amount, shipping_method, billing_name, billing_phone, shipping_name,
         shipping_address1, shipping_address2, shipping_city, shipping_zip, shipping_province,
         shipping_country, shipping_phone, private_notes, gift_note, raw, import_id, now(), 'done'
       FROM jsonb_to_recordset($1::jsonb) AS x(
         order_id text, email text, financial_status text, fulfillment_status text,
         created_at timestamptz, paid_at timestamptz, fulfilled_at timestamptz, cancelled_at timestamptz,
         currency text, subtotal numeric, shipping numeric, taxes numeric, amount_refunded numeric,
         total numeric, discount_code text, discount_amount numeric, shipping_method text,
         billing_name text, billing_phone text, shipping_name text, shipping_address1 text,
         shipping_address2 text, shipping_city text, shipping_zip text, shipping_province text,
         shipping_country text, shipping_phone text, private_notes text, gift_note text,
         raw jsonb, import_id int)
       ON CONFLICT (order_id) DO UPDATE SET
         email = EXCLUDED.email, financial_status = EXCLUDED.financial_status,
         fulfillment_status = EXCLUDED.fulfillment_status, created_at = EXCLUDED.created_at,
         paid_at = EXCLUDED.paid_at, fulfilled_at = EXCLUDED.fulfilled_at,
         cancelled_at = EXCLUDED.cancelled_at, currency = EXCLUDED.currency,
         subtotal = EXCLUDED.subtotal, shipping = EXCLUDED.shipping, taxes = EXCLUDED.taxes,
         amount_refunded = EXCLUDED.amount_refunded, total = EXCLUDED.total,
         discount_code = EXCLUDED.discount_code, discount_amount = EXCLUDED.discount_amount,
         shipping_method = EXCLUDED.shipping_method, billing_name = EXCLUDED.billing_name,
         billing_phone = EXCLUDED.billing_phone, shipping_name = EXCLUDED.shipping_name,
         shipping_address1 = EXCLUDED.shipping_address1, shipping_address2 = EXCLUDED.shipping_address2,
         shipping_city = EXCLUDED.shipping_city, shipping_zip = EXCLUDED.shipping_zip,
         shipping_province = EXCLUDED.shipping_province, shipping_country = EXCLUDED.shipping_country,
         shipping_phone = EXCLUDED.shipping_phone, private_notes = EXCLUDED.private_notes,
         gift_note = EXCLUDED.gift_note, raw = EXCLUDED.raw, import_id = EXCLUDED.import_id,
         updated_at = now()`,
      [JSON.stringify(orderRows)]
    );

    await client.query('DELETE FROM order_items WHERE order_id = ANY($1)', [orders.map((o) => o.order_id)]);
    await client.query(
      `INSERT INTO order_items (order_id, line_no, quantity, name, price, sku, variant, fulfillment_status)
       SELECT order_id, line_no, quantity, name, price, sku, variant, fulfillment_status
       FROM jsonb_to_recordset($1::jsonb) AS x(order_id text, line_no int, quantity int, name text,
         price numeric, sku text, variant text, fulfillment_status text)`,
      [JSON.stringify(items)]
    );

    await client.query('COMMIT');
    return imp.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { importOrdersCsv, buildOrders };
