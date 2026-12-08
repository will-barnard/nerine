const express = require('express');
const { pool } = require('../db');
const { listSubscribers, summarize } = require('../services/subscriptions');
const { toCsv } = require('../services/csv');
const D = require('../services/dates');

const router = express.Router();

// The list omits each subscriber's full charge history to keep the payload
// small; the detail endpoint has it.
const listShape = ({ charges, ...s }) => ({ ...s, recentCharges: charges.slice(-6) });

router.get('/subscriptions', async (_req, res, next) => {
  try {
    const { asOf, subscribers } = await listSubscribers();
    res.json({
      asOf,
      today: D.todayInShopTz(),
      stats: summarize(subscribers),
      subscribers: subscribers.map(listShape),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/subscriptions/export.csv', async (_req, res, next) => {
  try {
    const { subscribers } = await listSubscribers();
    const rows = [
      ['Name', 'Email', 'Phone', 'Status', 'Cadence', 'Delivery day', 'Style', 'Price', 'Last charge',
        'Next charge', 'Charges', 'Address', 'Apt', 'City', 'Zip', 'Notes'],
      ...subscribers.map((s) => [
        s.name, s.email, s.phone, s.status.value, s.cadence.kind, D.WEEKDAYS[s.weekday.value], s.plan.style || '',
        s.plan.price ?? '', s.lastCharge, s.nextCharge || '', s.chargeCount, s.address.line1, s.address.line2,
        s.address.city, s.address.zip, s.notes,
      ]),
    ];
    res.type('text/csv').attachment(`nerine-subscribers-${D.todayInShopTz()}.csv`).send(toCsv(rows));
  } catch (err) {
    next(err);
  }
});

router.get('/subscriptions/:email', async (req, res, next) => {
  try {
    const email = req.params.email.toLowerCase();
    const { asOf, subscribers } = await listSubscribers();
    const sub = subscribers.find((s) => s.email === email);
    if (!sub) return res.status(404).json({ error: 'No subscriber with that email' });
    const changes = await pool.query(
      'SELECT * FROM schedule_changes WHERE email = $1 ORDER BY original_date',
      [email]
    );
    res.json({ asOf, subscriber: sub, changes: changes.rows });
  } catch (err) {
    next(err);
  }
});

// Override any inferred field. Send null (or omit) to fall back to inference.
router.put('/subscriptions/:email/override', express.json(), async (req, res, next) => {
  try {
    const email = req.params.email.toLowerCase();
    const { cadence = null, delivery_weekday = null, status = null, notes = '' } = req.body || {};
    if (cadence !== null && !['weekly', 'biweekly', 'monthly'].includes(cadence)) {
      return res.status(400).json({ error: 'cadence must be weekly, biweekly or monthly' });
    }
    if (delivery_weekday !== null && !(Number.isInteger(delivery_weekday) && delivery_weekday >= 0 && delivery_weekday <= 6)) {
      return res.status(400).json({ error: 'delivery_weekday must be 0 (Sunday) – 6 (Saturday)' });
    }
    if (status !== null && !['active', 'paused', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: 'status must be active, paused or cancelled' });
    }
    const { rows } = await pool.query(
      `INSERT INTO subscription_overrides (email, cadence, delivery_weekday, status, notes, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (email) DO UPDATE SET cadence = $2, delivery_weekday = $3, status = $4, notes = $5,
         updated_by = $6, updated_at = now()
       RETURNING *`,
      [email, cadence, delivery_weekday, status, String(notes || ''), req.user.id]
    );
    res.json({ override: rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
