// Orders board: web orders grouped by the day they go out. Replaces the
// paper tickets: a designer claims an order, marks it made, then ready (pickup)
// or out (delivery), then done. Squarespace history is imported as 'done' so
// it never clutters the board.
const express = require('express');
const { pool } = require('../db');
const D = require('../services/dates');

const router = express.Router();
const JOB_FLOW = ['new', 'claimed', 'made', 'ready', 'out', 'done'];

const LIST_SQL = `
  SELECT o.order_id, o.status, o.fulfillment_method, o.fulfillment_date, o.pickup_location, o.delivery_zone,
         o.customer_name, o.customer_phone, o.email, o.recipient, o.order_note, o.gift_note, o.job_status,
         o.claimed_by, u.name AS claimed_by_name, o.staff_notes, o.total, o.created_at, o.job_updated_at,
         COALESCE(json_agg(json_build_object('qty', i.quantity, 'name', i.name, 'variant', i.variant, 'fields', i.fields)
           ORDER BY i.line_no) FILTER (WHERE i.id IS NOT NULL), '[]') AS items
    FROM orders o
    LEFT JOIN order_items i ON i.order_id = o.order_id
    LEFT JOIN users u ON u.id = o.claimed_by
   WHERE o.source = 'web'`;

// ?from=&to= (fulfillment dates, default today..+7), ?include=pending to see
// unpaid checkouts (debugging), ?open=1 for everything not done regardless of date.
router.get('/orders', async (req, res, next) => {
  try {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : D.todayInShopTz();
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? req.query.to : D.addDays(from, 7);
    const statuses = req.query.include === 'pending' ? ['paid', 'pending'] : ['paid'];
    const params = [statuses];
    let where = ' AND o.status = ANY($1)';
    if (req.query.open === '1') {
      where += " AND o.job_status <> 'done'";
    } else {
      params.push(from, to);
      // Shipping and gift cards have no date; they show on the day they were bought.
      where += ` AND COALESCE(o.fulfillment_date, (o.created_at AT TIME ZONE '${D.SHOP_TZ}')::date) BETWEEN $2 AND $3`;
    }
    const { rows } = await pool.query(
      `${LIST_SQL}${where} GROUP BY o.order_id, u.name
       ORDER BY COALESCE(o.fulfillment_date, (o.created_at AT TIME ZONE '${D.SHOP_TZ}')::date), o.created_at`,
      params
    );
    res.json({ from, to, orders: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/orders/:id', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`${LIST_SQL} AND o.order_id = $1 GROUP BY o.order_id, u.name`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'order not found' });
    res.json({ order: rows[0] });
  } catch (err) {
    next(err);
  }
});

// Staff edits: job status, claim, notes, and moving the date (customer called).
// Money (refunds, cancellations) is done in the Stripe dashboard on purpose;
// see the README for why that isn't mirrored here yet.
router.patch('/orders/:id', express.json(), async (req, res, next) => {
  try {
    const b = req.body || {};
    const sets = [];
    const params = [req.params.id];
    const add = (sql, v) => {
      params.push(v);
      sets.push(sql.replace('?', `$${params.length}`));
    };
    if (b.job_status !== undefined) {
      if (!JOB_FLOW.includes(b.job_status)) return res.status(400).json({ error: 'unknown job status' });
      add('job_status = ?', b.job_status);
      // Claiming is implicit in moving an order forward from "new".
      if (b.job_status !== 'new' && b.claim !== false) sets.push(`claimed_by = COALESCE(claimed_by, ${Number(req.user.id)})`);
      if (b.job_status === 'new') sets.push('claimed_by = NULL');
      if (b.job_status === 'done') sets.push('fulfilled_at = COALESCE(fulfilled_at, now())', "fulfillment_status = 'fulfilled'");
    }
    if (b.claim === true) add('claimed_by = ?', req.user.id);
    if (b.claim === false) sets.push('claimed_by = NULL');
    if (b.staff_notes !== undefined) add('staff_notes = ?', String(b.staff_notes).slice(0, 4000));
    if (b.fulfillment_date !== undefined) {
      if (b.fulfillment_date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(b.fulfillment_date)) return res.status(400).json({ error: 'bad date' });
      add('fulfillment_date = ?', b.fulfillment_date);
    }
    if (!sets.length) return res.status(400).json({ error: 'nothing to change' });
    sets.push('job_updated_at = now()', 'updated_at = now()');
    const { rowCount } = await pool.query(`UPDATE orders SET ${sets.join(', ')} WHERE order_id = $1 AND source = 'web'`, params);
    if (!rowCount) return res.status(404).json({ error: 'order not found' });
    const { rows } = await pool.query(`${LIST_SQL} AND o.order_id = $1 GROUP BY o.order_id, u.name`, [req.params.id]);
    res.json({ order: rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
