// Minimal, reproducible migration runner: applies db/migrations/*.sql in order, once, inside a transaction each.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const config = require('../config');

async function migrate({ databaseUrl = config.databaseUrl, reset = false, quiet = false } = {}) {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    if (reset) await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const dir = path.join(__dirname, 'migrations');
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(file)) continue;
      await client.query('BEGIN');
      try {
        await client.query(fs.readFileSync(path.join(dir, file), 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        if (!quiet) console.log(`applied ${file}`);
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${e.message}`);
      }
    }
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  migrate({ reset: process.argv.includes('--reset') }).then(() => console.log('migrations complete')).catch((e) => { console.error(e.message); process.exit(1); });
}

module.exports = { migrate };
