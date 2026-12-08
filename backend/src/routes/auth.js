const express = require('express');
const crypto = require('crypto');
const { pool } = require('../db');
const { hashPassword, verifyPassword, issueSession, clearSession } = require('../services/auth');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

const normEmail = (e) => String(e || '').trim().toLowerCase();
function validateNewUser({ email, password }) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normEmail(email))) return 'Enter a valid email';
  if (!password || String(password).length < 10) return 'Password must be at least 10 characters';
  return null;
}

router.get('/auth/status', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM users');
    res.json({
      needsSetup: rows[0].n === 0,
      setupTokenRequired: rows[0].n === 0 && !!process.env.SETUP_TOKEN,
      user: req.user || null,
    });
  } catch (err) {
    next(err);
  }
});

// Bootstrap: only works while there are no users at all.
router.post('/auth/setup', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { email, name = '', password, setupToken } = req.body || {};
    const token = process.env.SETUP_TOKEN;
    if (token) {
      const a = Buffer.from(String(setupToken || ''));
      const b = Buffer.from(token);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(403).json({ error: 'Setup token is incorrect' });
      }
    }
    const invalid = validateNewUser({ email, password });
    if (invalid) return res.status(400).json({ error: invalid });

    await client.query('BEGIN');
    await client.query('LOCK TABLE users IN EXCLUSIVE MODE');
    const { rows } = await client.query('SELECT count(*)::int AS n FROM users');
    if (rows[0].n > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Setup is already complete — sign in instead' });
    }
    const ins = await client.query(
      `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'admin')
       RETURNING id, email, name, role`,
      [normEmail(email), String(name).trim(), hashPassword(String(password))]
    );
    await client.query('COMMIT');
    issueSession(res, ins.rows[0]);
    res.status(201).json({ user: ins.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

router.post('/auth/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [normEmail(email)]);
    const user = rows[0];
    if (!user || !verifyPassword(String(password || ''), user.password_hash)) {
      return res.status(401).json({ error: 'Email or password is incorrect' });
    }
    issueSession(res, user);
    res.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  } catch (err) {
    next(err);
  }
});

router.post('/auth/logout', (_req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

// --- Staff accounts (admin only) ---

router.get('/users', requireAdmin, async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT id, email, name, role, created_at FROM users ORDER BY created_at');
    res.json({ users: rows });
  } catch (err) {
    next(err);
  }
});

// No email invites yet (no mail provider wired up): the admin sets an initial
// password and hands it over in person.
router.post('/users', requireAdmin, async (req, res, next) => {
  try {
    const { email, name = '', password, role = 'staff' } = req.body || {};
    const invalid = validateNewUser({ email, password });
    if (invalid) return res.status(400).json({ error: invalid });
    if (!['admin', 'staff'].includes(role)) return res.status(400).json({ error: 'Role must be admin or staff' });
    const { rows } = await pool.query(
      `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO NOTHING RETURNING id, email, name, role, created_at`,
      [normEmail(email), String(name).trim(), hashPassword(String(password)), role]
    );
    if (!rows.length) return res.status(409).json({ error: 'A user with that email already exists' });
    res.status(201).json({ user: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/users/:id', requireAdmin, async (req, res, next) => {
  try {
    if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: "You can't remove yourself" });
    await pool.query('DELETE FROM users WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.put('/me/password', async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Sign in required' });
    const { current, password } = req.body || {};
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!verifyPassword(String(current || ''), rows[0].password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    if (!password || String(password).length < 10) {
      return res.status(400).json({ error: 'Password must be at least 10 characters' });
    }
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(String(password)), req.user.id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
