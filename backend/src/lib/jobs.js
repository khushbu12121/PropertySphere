// Postgres-backed job queue (outbox). Jobs are claimed with SKIP LOCKED so multiple workers are safe,
// retried with backoff, and recorded as failed after max_attempts for admin-controlled recovery.
const { query } = require('./db');
const logger = require('./logger');

async function enqueue(db, type, payload = {}, { dedupeKey, runAt } = {}) {
  await (db || { query }).query(
    `INSERT INTO jobs (type, payload, dedupe_key, run_at) VALUES ($1,$2,$3,COALESCE($4, now())) ON CONFLICT (dedupe_key) DO NOTHING`,
    [type, payload, dedupeKey || null, runAt || null]
  );
}

async function processBatch(handlers, limit = 10) {
  const { rows } = await query(
    `UPDATE jobs SET status = 'running', attempts = attempts + 1, updated_at = now()
      WHERE id IN (SELECT id FROM jobs WHERE status = 'pending' AND run_at <= now() ORDER BY run_at LIMIT $1 FOR UPDATE SKIP LOCKED)
      RETURNING *`,
    [limit]
  );
  for (const job of rows) {
    const handler = handlers[job.type];
    try {
      if (!handler) throw new Error(`No handler for job type ${job.type}`);
      await handler(job.payload, job);
      await query(`UPDATE jobs SET status = 'done', last_error = NULL, updated_at = now() WHERE id = $1`, [job.id]);
    } catch (err) {
      const final = job.attempts >= job.max_attempts;
      await query(
        `UPDATE jobs SET status = $2, last_error = $3, run_at = now() + ($4 || ' seconds')::interval, updated_at = now() WHERE id = $1`,
        [job.id, final ? 'failed' : 'pending', String(err.message).slice(0, 500), String(2 ** job.attempts * 5)]
      );
      logger.warn('job_failed', { jobId: job.id, type: job.type, attempt: job.attempts, final, err: err.message });
    }
  }
  return rows.length;
}

module.exports = { enqueue, processBatch };
