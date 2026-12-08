const fs = require('fs');
const path = require('path');
const { Pool, types } = require('pg');

// Return DATE columns as 'YYYY-MM-DD' strings. The default parses them into JS
// Dates at local midnight, which silently shifts a day whenever the server TZ
// isn't the shop's — and every date in this app is a calendar day, not an instant.
types.setTypeParser(1082, (v) => v);
// NUMERIC → JS number. Money here is two-decimal and well inside float precision.
types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'nerine',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
  max: 10,
});

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

// Numbered .sql migrations applied on boot and tracked in schema_migrations.
// Postgres runs as a Beachhead stateful service with a persistent volume, so an
// init.sql mount would only ever run once — schema changes have to come from here.
async function migrate() {
  const client = await pool.connect();
  try {
    // Serialise concurrent boots (blue/green overlap) on an advisory lock.
    await client.query('SELECT pg_advisory_lock(727001)');
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const { rows } = await client.query('SELECT name FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.name));
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`[migrate] applied ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        err.message = `migration ${file} failed: ${err.message}`;
        throw err;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727001)').catch(() => {});
    client.release();
  }
}

// Postgres may still be starting when the backend boots (cold start after an
// auto-pause, or the first deploy). Retry connection errors; fail fast on
// anything else, since a bad migration won't fix itself.
async function migrateWithRetry({ attempts = 20, delayMs = 3000 } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await migrate();
    } catch (err) {
      const transient = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', '57P03'].includes(err.code);
      if (!transient || i >= attempts) throw err;
      console.log(`[migrate] database not ready (${err.code}), retry ${i}/${attempts}`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

async function getSetting(key, fallback) {
  const { rows } = await pool.query('SELECT value FROM settings WHERE key = $1', [key]);
  return rows.length ? rows[0].value : fallback;
}

module.exports = { pool, migrate: migrateWithRetry, getSetting };
