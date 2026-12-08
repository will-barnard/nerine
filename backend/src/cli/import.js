// Import a Squarespace orders CSV from the command line:
//   npm run import -- path/to/orders.csv
// Same code path as the upload in the admin, minus the HTTP. Handy for seeding
// a local database or importing inside the container:
//   docker compose exec backend npm run import -- /tmp/orders.csv
const fs = require('fs');
const path = require('path');
const { pool, migrate } = require('../db');
const { importOrdersCsv } = require('../services/importer');

(async () => {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: npm run import -- <orders.csv>');
    process.exit(2);
  }
  await migrate();
  const imp = await importOrdersCsv(fs.readFileSync(file, 'utf8'), { filename: path.basename(file) });
  console.log(`imported ${imp.order_count} orders (${imp.new_orders} new) from ${imp.row_count} rows; data as of ${imp.data_as_of}`);
  await pool.end();
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
