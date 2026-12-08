const { pool } = require('../db');
const { readSession } = require('../services/auth');

// Loads req.user from the session cookie. The user row is re-read on every
// request so deleting a staff account takes effect immediately rather than when
// their 30-day cookie expires.
async function loadUser(req, _res, next) {
  try {
    const s = readSession(req);
    if (s) {
      const { rows } = await pool.query('SELECT id, email, name, role FROM users WHERE id = $1', [s.uid]);
      req.user = rows[0] || null;
    }
    next();
  } catch (err) {
    next(err);
  }
}

function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in required' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in required' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
  next();
}

module.exports = { loadUser, requireUser, requireAdmin };
