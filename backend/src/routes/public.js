// Routes the public storefront calls. Mounted before the sign-in check.
const express = require('express');
const { pool } = require('../db');

const router = express.Router();

// Small in-memory limiter: a contact form doesn't need Redis. Resets on
// restart, which is fine for its purpose (stopping a bot loop, not abuse at scale).
const hits = new Map();
function rateLimited(ip, limit = 5, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > limit;
}

const str = (v, max = 5000) => String(v ?? '').slice(0, max);

router.post('/contact', async (req, res, next) => {
  try {
    const { form = 'contact', page = '', values = {}, website = '' } = req.body || {};
    // Honeypot filled: answer like a success so the bot moves on, store nothing.
    if (website) return res.status(201).json({ ok: true });
    if (rateLimited(req.ip)) {
      return res.status(429).json({ error: 'too many messages. please try again in a few minutes.' });
    }
    if (typeof values !== 'object' || Array.isArray(values) || !Object.keys(values).length) {
      return res.status(400).json({ error: 'the form was empty.' });
    }
    const fields = {};
    for (const [k, v] of Object.entries(values).slice(0, 40)) fields[str(k, 200)] = typeof v === 'boolean' ? v : str(v);
    // Pull out email and name for the inbox list. Keys are the form's own
    // labels ("first name", "email", …).
    const find = (re) => Object.entries(fields).find(([k, v]) => re.test(k) && typeof v === 'string' && v.trim())?.[1] || '';
    const email = find(/^email$/i) || find(/email/i);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return res.status(400).json({ error: 'please enter a valid email address.' });
    }
    const name = [find(/first name/i), find(/last name/i)].filter(Boolean).join(' ') || find(/name/i);
    await pool.query(
      `INSERT INTO contact_messages (form, page, email, name, fields, ip, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [str(form, 200), str(page, 300), email, name, JSON.stringify(fields), req.ip || '', str(req.get('user-agent'), 400)]
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Phase 2: Stripe Checkout. Until then the storefront shows a "checkout is
// coming soon, email/call to order" message when it gets this 501.
router.post('/checkout', (_req, res) => {
  res.status(501).json({ error: 'Online checkout is not built yet (phase 2: Stripe).' });
});

module.exports = router;
