// Self-contained auth: scrypt password hashes and an HMAC-signed, HttpOnly
// session cookie. No session table and no dependency — Node's crypto covers it.
//
// The first account created becomes admin (bootstrap); after that only an admin
// can add staff. If SETUP_TOKEN is set, bootstrap also requires it, which closes
// the window where someone else finds the subdomain before Will sets it up.

const crypto = require('crypto');

const COOKIE = 'nerine_session';
const MAX_AGE_S = 60 * 60 * 24 * 30; // 30 days — a shop tablet shouldn't log out weekly

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) {
    // Config error, not a transient one: refuse to sign sessions with a weak key.
    const err = new Error('SESSION_SECRET is missing or shorter than 32 characters');
    err.status = 500;
    throw err;
  }
  return s;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltB64, hashB64] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sign = (payload) => crypto.createHmac('sha256', secret()).update(payload).digest('base64url');

function issueSession(res, user) {
  const payload = b64url(JSON.stringify({ uid: user.id, exp: Math.floor(Date.now() / 1000) + MAX_AGE_S }));
  const value = `${payload}.${sign(payload)}`;
  res.cookie(COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE_S * 1000,
    path: '/',
  });
}

function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function readSession(req) {
  const raw = readCookie(req, COOKIE);
  if (!raw) return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!data.exp || data.exp < Date.now() / 1000) return null;
    return data;
  } catch {
    return null;
  }
}

module.exports = { hashPassword, verifyPassword, issueSession, clearSession, readSession };
