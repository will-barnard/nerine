// Copy the archived Squarespace photos (tools/site-snapshot downloads them to
// storefront/public/media) into brew-bucket under sqsp/, so the site no
// longer depends on Squarespace's CDN once it's cancelled.
//
//   BREW_BUCKET_URL=… BREW_BUCKET_KEY=… npm run media:upload -- ../storefront/public/media
//
// Safe to re-run: objects already in the bucket are skipped (HEAD first), and
// brew-bucket dedupes identical content anyway. Afterwards set "storefront
// photos" to the bucket in petal hq → settings.
const fs = require('fs');
const path = require('path');
const { client, BUCKET } = require('../services/media');

const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.endsWith('.part') ? [] : [p];
  });
}

(async () => {
  const root = process.argv[2];
  if (!root) {
    console.error('usage: npm run media:upload -- <storefront/public/media>');
    process.exit(2);
  }
  const bb = await client();
  const files = walk(root);
  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  for (const file of files) {
    // Stored under the decoded filename (as on disk). /api/media decodes the
    // request path, so a content key spelled either way ("IMG_1%2B2.png" or
    // "IMG_1+2.png") lands on the same object.
    const rel = path.relative(root, file).split(path.sep).join('/');
    const key = `sqsp/${rel}`;
    try {
      if (await bb.head(BUCKET, key)) {
        skipped++;
        continue;
      }
      // NAS asleep → 503: retry with backoff rather than failing the run.
      for (let attempt = 1; ; attempt++) {
        try {
          await bb.putFile(BUCKET, key, file, { contentType: TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
          break;
        } catch (e) {
          if (e.status !== 503 || attempt >= 5) throw e;
          await new Promise((r) => setTimeout(r, attempt * 5000));
        }
      }
      uploaded++;
      if (uploaded % 20 === 0) console.log(`uploaded ${uploaded}…`);
    } catch (e) {
      failed++;
      console.error(`failed ${key}: ${e.message}`);
    }
  }
  console.log(`done: ${uploaded} uploaded, ${skipped} already there, ${failed} failed (bucket "${BUCKET}")`);
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
