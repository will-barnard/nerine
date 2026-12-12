// Product photos and other uploads, stored in brew-bucket.
//
// Keys:
//   uploads/<yyyy>/<uuid>-<name>   files uploaded in petal hq
//   sqsp/<asset-uuid>/<name>       the archived Squarespace photos (cli/upload-media.js)
// Everything in site content refers to images by key; the storefront turns a
// key into a URL (CDN, bucket via /api/media, or local).
//
// The bucket isn't public, so the backend streams objects out at
// GET /api/media/<key>. Keys are content-unique (a new upload gets a new
// key), so responses are cacheable forever.

const crypto = require('crypto');
const path = require('path');
const { pool } = require('../db');

const BUCKET = process.env.BREW_BUCKET_BUCKET || 'nerine';
const PUBLIC_PREFIXES = ['uploads/', 'sqsp/'];
const MAX_UPLOAD = 25 * 1024 * 1024;

let clientPromise = null;
function client() {
  if (!process.env.BREW_BUCKET_URL || !process.env.BREW_BUCKET_KEY) {
    // Config, not a transient failure: say exactly what's missing.
    throw Object.assign(new Error('media storage is not configured (set BREW_BUCKET_URL and BREW_BUCKET_KEY)'), { status: 501 });
  }
  // The vendored client is an ES module; this backend is CommonJS.
  clientPromise ||= import('../vendor/brew-bucket.mjs').then(
    ({ BrewBucket }) => new BrewBucket({ baseUrl: process.env.BREW_BUCKET_URL, apiKey: process.env.BREW_BUCKET_KEY })
  );
  return clientPromise;
}

function safeName(name) {
  const base = path.basename(String(name || 'image')).toLowerCase();
  const ext = (path.extname(base).match(/^\.(jpe?g|png|webp|gif|avif)$/) || [''])[0];
  const stem = base.replace(/\.[^.]*$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'image';
  return stem + ext;
}

// Streams the request straight through to brew-bucket; nothing is buffered.
async function uploadStream(req, { filename, contentType, size, userId }) {
  if (!/^image\//.test(contentType || '')) throw Object.assign(new Error('only images can be uploaded'), { status: 415 });
  if (!size) throw Object.assign(new Error('Content-Length is required'), { status: 411 });
  if (size > MAX_UPLOAD) throw Object.assign(new Error('images are limited to 25 MB'), { status: 413 });
  const bb = await client();
  const key = `uploads/${new Date().getFullYear()}/${crypto.randomUUID().slice(0, 8)}-${safeName(filename)}`;
  try {
    await bb.put(BUCKET, key, req, { contentType, contentLength: size, metadata: { source: 'petal-hq' } });
  } catch (e) {
    // 503 from brew-bucket = the NAS is asleep/offline: worth a retry, not a bug.
    if (e.status === 503) throw Object.assign(new Error('photo storage is offline right now; try again in a minute'), { status: 503 });
    throw e;
  }
  await pool.query(
    'INSERT INTO media (key, filename, content_type, size, uploaded_by) VALUES ($1, $2, $3, $4, $5)',
    [key, String(filename || '').slice(0, 200), contentType, size, userId || null]
  );
  return { key };
}

async function serve(key, res) {
  if (!PUBLIC_PREFIXES.some((p) => key.startsWith(p)) || key.includes('..')) {
    return res.status(404).json({ error: 'not found' });
  }
  const bb = await client();
  let upstream;
  try {
    upstream = await bb.get(BUCKET, key);
  } catch (e) {
    if (e.status === 404) return res.status(404).json({ error: 'not found' });
    if (e.status === 503) {
      res.set('Retry-After', '30');
      return res.status(503).json({ error: 'photo storage is offline' });
    }
    throw e;
  }
  res.set('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
  const len = upstream.headers.get('content-length');
  if (len) res.set('Content-Length', len);
  const etag = upstream.headers.get('etag');
  if (etag) res.set('ETag', etag);
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  const { Readable } = require('stream');
  Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res);
}

module.exports = { uploadStream, serve, client, BUCKET, safeName };
