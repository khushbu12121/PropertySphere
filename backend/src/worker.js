// Background worker: processes the job queue (emails) and runs scheduled rent/lease maintenance.
// Safe to run multiple instances: jobs are claimed with SKIP LOCKED and scheduled tasks are idempotent.
const config = require('./config');
const logger = require('./lib/logger');
const { query, pool } = require('./lib/db');
const { processBatch, enqueue } = require('./lib/jobs');
const email = require('./integrations/email');
const money = require('./modules/money.service');

const handlers = {
  async send_email({ userId, subject, body }) {
    const { rows } = await query(`SELECT email FROM users WHERE id = $1`, [userId]);
    await email.send({ to: rows[0] && rows[0].email, subject, body });
  },
  async daily_rent_maintenance() {
    const o = await money.markOverdue();
    const e = await money.expireLeases();
    logger.info('scheduled_maintenance', { overdueChecked: o, leasesExpired: e });
  },
};

let running = true;
async function loop() {
  while (running) {
    try {
      // One scheduled run per day (dedupe key makes enqueueing idempotent across workers/restarts).
      await enqueue(null, 'daily_rent_maintenance', {}, { dedupeKey: `daily:${new Date().toISOString().slice(0, 10)}` });
      const n = await processBatch(handlers);
      if (n) logger.info('jobs_processed', { count: n });
    } catch (err) {
      logger.error('worker_loop_error', { err: err.message });
    }
    await new Promise((r) => setTimeout(r, config.jobPollMs));
  }
  await pool.end();
}

process.on('SIGTERM', () => { running = false; });
process.on('SIGINT', () => { running = false; });
logger.info('worker_started', { pollMs: config.jobPollMs });
loop();

module.exports = { handlers };
