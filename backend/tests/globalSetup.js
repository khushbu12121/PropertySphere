// Fresh schema + synthetic seed in the dedicated test database before the suite runs.
module.exports = async () => {
  require('./env');
  const { migrate } = require('../src/db/migrate');
  const { seed } = require('../src/db/seed');
  await migrate({ databaseUrl: process.env.DATABASE_URL, reset: true, quiet: true });
  await seed({ databaseUrl: process.env.DATABASE_URL, quiet: true });
};
