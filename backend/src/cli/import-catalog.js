// Import the Squarespace catalog snapshot into Postgres:
//   npm run import:catalog -- ../storefront/public/content/site.json [--overwrite]
// --overwrite also resets stock, visibility and purchasable flags edited in petal hq.
const fs = require('fs');
const { pool, migrate } = require('../db');
const { importFromSnapshot } = require('../services/catalog');

(async () => {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: npm run import:catalog -- <site.json> [--overwrite]');
    process.exit(2);
  }
  await migrate();
  const bundle = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (bundle.sample) throw new Error('that is the hand-written sample snapshot; run tools/site-snapshot first');
  const counts = await importFromSnapshot(bundle, { overwriteEdits: process.argv.includes('--overwrite') });
  console.log('imported', counts);
  await pool.end();
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
