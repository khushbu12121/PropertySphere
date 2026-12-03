// Container bootstrap helper: seeds synthetic demo data only when the database has no users yet.
require('../lib/pgtypes');
const { Client } = require('pg');
const config = require('../config');
const { seed } = require('./seed');

(async () => {
  if (process.env.SEED_DEMO_DATA === 'false') return console.log('SEED_DEMO_DATA=false, skipping seed');
  const c = new Client({ connectionString: config.databaseUrl });
  await c.connect();
  const { rows } = await c.query('SELECT count(*)::int AS n FROM users');
  await c.end();
  if (rows[0].n > 0) return console.log('database already has data, skipping seed');
  await seed();
})().catch((e) => { console.error(e.message); process.exit(1); });
