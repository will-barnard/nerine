const express = require('express');
const { pool } = require('../db');
const { buildSchedule } = require('../services/schedule');
const { toCsv } = require('../services/csv');
const D = require('../services/dates');

const router = express.Router();
const json = express.json();

const MAX_RANGE_DAYS = 120;

function rangeFrom(req) {
  const today = D.todayInShopTz();
  const from = D.isIsoDate(req.query.from) ? req.query.from : D.weekStart(today);
  const to = D.isIsoDate(req.query.to) ? req.query.to : D.addDays(from, 6 * 7 - 1);
  if (to < from) {
    const err = new Error('`to` is before `from`');
    err.status = 400;
    throw err;
  }
  if (D.diffDays(from, to) > MAX_RANGE_DAYS) {
    const err = new Error(`Range is limited to ${MAX_RANGE_DAYS} days`);
    err.status = 400;
    throw err;
  }
  return { from, to };
}

router.get('/schedule', async (req, res, next) => {
  try {
    res.json(await buildSchedule(rangeFrom(req)));
  } catch (err) {
    next(err);
  }
});

// Contact sheet for every planned change in the range — who to tell, and what
// their delivery is changing to.
router.get('/schedule/changes.csv', async (req, res, next) => {
  try {
    const s = await buildSchedule(rangeFrom(req));
    const fmt = (d) => {
      if (!d) return '';
      const wd = D.WEEKDAYS[D.weekday(d)];
      return `${wd[0].toUpperCase()}${wd.slice(1, 3)} ${d}`;
    };
    const rows = [
      ['Name', 'Email', 'Phone', 'Original delivery', 'Change', 'New delivery', 'Notified', 'Note', 'Plan'],
      ...s.worklist
        .filter((e) => e.change)
        .map((e) => [
          e.name, e.email, e.phone, fmt(e.originalDate), e.change.action, fmt(e.change.newDate),
          e.change.notified ? 'yes' : 'no', e.change.note, e.plan.variant,
        ]),
    ];
    res.type('text/csv').attachment(`nerine-reschedules-${s.from}-to-${s.to}.csv`).send(toCsv(rows));
  } catch (err) {
    next(err);
  }
});

function validateChange(body) {
  const { action, new_date: newDate } = body;
  if (!['move', 'skip'].includes(action)) return 'action must be move or skip';
  if (action === 'move' && !D.isIsoDate(newDate)) return 'new_date (YYYY-MM-DD) is required to move a delivery';
  return null;
}

// Upsert one change keyed by (email, original_date).
router.post('/schedule/changes', json, async (req, res, next) => {
  try {
    const b = req.body || {};
    const email = String(b.email || '').toLowerCase();
    if (!email || !D.isIsoDate(b.original_date)) {
      return res.status(400).json({ error: 'email and original_date are required' });
    }
    const invalid = validateChange(b);
    if (invalid) return res.status(400).json({ error: invalid });
    const newDate = b.action === 'move' ? b.new_date : null;
    if (newDate === b.original_date) {
      // Moving a delivery to its own date is "no change" — clear it instead.
      await pool.query('DELETE FROM schedule_changes WHERE email = $1 AND original_date = $2', [email, b.original_date]);
      return res.json({ change: null });
    }
    const { rows } = await pool.query(
      `INSERT INTO schedule_changes (email, original_date, action, new_date, note, notified, created_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (email, original_date) DO UPDATE SET action = $3, new_date = $4,
         note = COALESCE(NULLIF($5, ''), schedule_changes.note),
         -- The customer was told the old plan; a different plan means telling them again.
         notified = CASE WHEN schedule_changes.action = $3 AND schedule_changes.new_date IS NOT DISTINCT FROM $4
                         THEN schedule_changes.notified ELSE $6 END,
         updated_at = now()
       RETURNING *`,
      [email, b.original_date, b.action, newDate, String(b.note || ''), !!b.notified, req.user.id]
    );
    res.json({ change: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.patch('/schedule/changes/:id', json, async (req, res, next) => {
  try {
    const b = req.body || {};
    const sets = [];
    const vals = [];
    if ('notified' in b) {
      vals.push(!!b.notified);
      sets.push(`notified = $${vals.length}`);
    }
    if ('note' in b) {
      vals.push(String(b.note || ''));
      sets.push(`note = $${vals.length}`);
    }
    if (!sets.length) return res.status(400).json({ error: 'Nothing to update (notified, note)' });
    vals.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE schedule_changes SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length} RETURNING *`,
      vals
    );
    if (!rows.length) return res.status(404).json({ error: 'Change not found' });
    res.json({ change: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/schedule/changes/:id', async (req, res, next) => {
  try {
    await pool.query('DELETE FROM schedule_changes WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Move (or skip) every delivery currently landing on `date`. The common holiday
// case: "everything on Thu 12/24 goes out Wed 12/23".
router.post('/schedule/bulk', json, async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!D.isIsoDate(b.date)) return res.status(400).json({ error: 'date is required' });
    const invalid = validateChange(b);
    if (invalid) return res.status(400).json({ error: invalid });
    const s = await buildSchedule({ from: b.date, to: b.date });
    const targets = s.days[0].entries.filter((e) => !b.emails || b.emails.includes(e.email));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const e of targets) {
        await client.query(
          `INSERT INTO schedule_changes (email, original_date, action, new_date, note, created_by, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, now())
           ON CONFLICT (email, original_date) DO UPDATE SET action = $3, new_date = $4,
             note = COALESCE(NULLIF($5, ''), schedule_changes.note), notified = false, updated_at = now()`,
          [e.email, e.originalDate, b.action, b.action === 'move' ? b.new_date : null, String(b.note || ''), req.user.id]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    res.json({ updated: targets.length });
  } catch (err) {
    next(err);
  }
});

// --- Day overrides ---
// Per-date exceptions to the weekly closed days: close an open day (holiday)
// or open a closed one (an extra Tuesday before Christmas).

const listOverrides = async () =>
  (await pool.query('SELECT date, label, status FROM day_overrides ORDER BY date')).rows;

router.get('/day-overrides', async (_req, res, next) => {
  try {
    res.json({ overrides: await listOverrides() });
  } catch (err) {
    next(err);
  }
});

// Accepts one override or { overrides: [...] }. Upserts by date.
router.post('/day-overrides', json, async (req, res, next) => {
  try {
    const list = Array.isArray(req.body?.overrides) ? req.body.overrides : [req.body || {}];
    for (const o of list) {
      if (!D.isIsoDate(o.date)) return res.status(400).json({ error: `Invalid date: ${o.date}` });
      if (o.status !== undefined && !['open', 'closed'].includes(o.status)) {
        return res.status(400).json({ error: 'status must be open or closed' });
      }
    }
    for (const o of list) {
      await pool.query(
        `INSERT INTO day_overrides (date, label, status) VALUES ($1, $2, $3)
         ON CONFLICT (date) DO UPDATE SET label = $2, status = $3`,
        [o.date, String(o.label || '').slice(0, 100), o.status || 'closed']
      );
    }
    res.status(201).json({ overrides: await listOverrides() });
  } catch (err) {
    next(err);
  }
});

// Removing an override puts the date back on the weekly rule.
router.delete('/day-overrides/:date', async (req, res, next) => {
  try {
    await pool.query('DELETE FROM day_overrides WHERE date = $1', [req.params.date]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// --- Settings ---

router.get('/settings', async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT key, value FROM settings');
    res.json({ settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
  } catch (err) {
    next(err);
  }
});

const SETTING_VALIDATORS = {
  delivery_weekdays: (v) => Array.isArray(v) && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6),
  closed_weekdays: (v) => Array.isArray(v) && v.length < 7 && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6),
  daily_capacity: (v) => Number.isInteger(v) && v >= 0 && v <= 1000,
  subscription_product_names: (v) => Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'string' && s.trim()),
  // Checkout fulfillment (phase 2). Money is integer cents throughout.
  pickup_locations: (v) => Array.isArray(v) && v.length <= 10 && v.every((l) => isObj(l) && slug(l.id) && str(l.name) && typeof l.enabled === 'boolean'),
  delivery_zones: (v) => Array.isArray(v) && v.length <= 50 && v.every((z) => isObj(z) && slug(z.id) && str(z.name)
    && cents(z.fee) && (z.min_order == null || cents(z.min_order))
    && Array.isArray(z.zips) && z.zips.length > 0 && z.zips.every((zip) => /^\d{5}$/.test(zip))),
  shipping: (v) => isObj(v) && typeof v.enabled === 'boolean' && cents(v.flat_rate),
  media_source: (v) => isObj(v) && ['cdn', 'bucket'].includes(v.mode) && (v.imageBase == null || typeof v.imageBase === 'string'),
  order_lead: (v) => isObj(v) && int(v.lead_days, 0, 30) && int(v.cutoff_hour, 0, 24) && int(v.max_days_ahead, 1, 365),
};
function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function slug(v) { return typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v); }
function str(v) { return typeof v === 'string' && v.trim().length > 0 && v.length <= 200; }
function cents(v) { return Number.isInteger(v) && v >= 0 && v <= 10000000; }
function int(v, min, max) { return Number.isInteger(v) && v >= min && v <= max; }

router.put('/settings', json, async (req, res, next) => {
  try {
    const entries = Object.entries(req.body || {});
    for (const [k, v] of entries) {
      if (!SETTING_VALIDATORS[k]) return res.status(400).json({ error: `Unknown setting: ${k}` });
      if (!SETTING_VALIDATORS[k](v)) return res.status(400).json({ error: `Invalid value for ${k}` });
    }
    for (const [k, v] of entries) {
      await pool.query(
        `INSERT INTO settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = $2::jsonb`,
        [k, JSON.stringify(v)]
      );
    }
    const { rows } = await pool.query('SELECT key, value FROM settings');
    res.json({ settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
