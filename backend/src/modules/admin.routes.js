// Admin operations: audit log, job recovery, integration status and incident diagnostics (Assessment 15).
const router = require('express').Router();
const { z } = require('zod');
const { query, tx } = require('../lib/db');
const { ok, wrap, parse, pageParams, pageMeta, where } = require('../lib/http');
const { E } = require('../lib/errors');
const { requireRole } = require('../lib/auth');
const { audit } = require('../lib/audit');
const money = require('./money.service');
const cache = require('../lib/cache');

router.use(requireRole('admin'));

router.get('/audit-logs', wrap(async (req, res) => {
  const p = pageParams(req.query);
  const w = where();
  if (req.query.entityType) w.add('a.entity_type = ?', req.query.entityType);
  if (req.query.action) w.add('a.action ILIKE ?', `${req.query.action}%`);
  const total = (await query(`SELECT count(*)::int n FROM audit_logs a ${w.sql}`, w.params)).rows[0].n;
  const { rows } = await query(`SELECT a.*, u.full_name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ${w.sql} ORDER BY a.id DESC LIMIT ${p.limit} OFFSET ${p.offset}`, w.params);
  ok(res, rows, 200, pageMeta(p, total));
}));

router.get('/jobs', wrap(async (req, res) => {
  const { rows } = await query(`SELECT * FROM jobs ${req.query.status ? 'WHERE status = $1' : ''} ORDER BY id DESC LIMIT 100`, req.query.status ? [req.query.status] : []);
  const counts = (await query(`SELECT status, count(*)::int n FROM jobs GROUP BY 1`)).rows;
  ok(res, rows, 200, { counts });
}));

// Controlled recovery path for failed background jobs.
router.post('/jobs/:id/retry', wrap(async (req, res) => {
  const { rows } = await query(`UPDATE jobs SET status = 'pending', attempts = 0, run_at = now(), last_error = NULL, updated_at = now() WHERE id = $1 AND status = 'failed' RETURNING *`, [req.params.id]);
  if (!rows[0]) throw E.conflict('JOB_NOT_FAILED', 'Only failed jobs can be retried');
  await audit(null, { actorId: req.user.id, action: 'job.retried', entityType: 'job', entityId: req.params.id, requestId: req.id });
  ok(res, rows[0]);
}));

router.post('/jobs/run-scheduled', wrap(async (req, res) => {
  const overdue = await money.markOverdue();
  const expired = await money.expireLeases();
  await cache.bust('listings:');
  ok(res, { overdueChecked: overdue, leasesExpired: expired });
}));

router.get('/integrations', wrap(async (_req, res) => {
  ok(res, [
    { name: 'Maps / geocoding', provider: 'Built-in city gazetteer + OpenStreetMap links', mode: 'offline approximation', genuine: 'OSM map links are real public maps; geocoding is city-centroid only' },
    { name: 'Object storage', provider: 'Local filesystem adapter (S3-compatible interface)', mode: 'local', genuine: 'Files are really stored, checksummed and served via authorized API' },
    { name: 'E-signature', provider: 'E-sign sandbox (simulated)', mode: 'sandbox', genuine: 'Not legally binding; completion via HMAC-signed webhook' },
    { name: 'Payments', provider: 'Payment sandbox (simulated)', mode: 'sandbox', genuine: 'No real money; idempotency + signed refund webhook implemented' },
    { name: 'Email', provider: 'Local outbox log (simulated)', mode: 'mock', genuine: 'Queued via job worker with retries; written to storage/outbox/emails.log' },
    { name: 'In-app notifications', provider: 'PostgreSQL', mode: 'real', genuine: 'Fully implemented' },
    { name: 'Analytics & geo', provider: 'FastAPI service', mode: 'real', genuine: 'Fully implemented (separate service)' },
  ]);
}));

// â”€â”€â”€â”€â”€â”€â”€â”€â”€ Incident simulation & diagnostics â”€â”€â”€â”€â”€â”€â”€â”€â”€
const CHECKS = {
  incorrect_availability: {
    title: 'Listings shown as available on non-vacant units',
    sql: `SELECT l.id AS listing_id, l.title, u.id AS unit_id, u.status AS unit_status FROM listings l JOIN units u ON u.id = l.unit_id WHERE l.status = 'published' AND u.status <> 'vacant'`,
    repair: `UPDATE listings l SET status = 'paused', updated_at = now() FROM units u WHERE u.id = l.unit_id AND l.status = 'published' AND u.status <> 'vacant'`,
  },
  duplicate_applications: {
    title: 'Applicants with more than one live application on the same listing',
    sql: `SELECT listing_id, applicant_id, count(*)::int AS live FROM applications WHERE status IN ('submitted','under_review','approved') GROUP BY 1,2 HAVING count(*) > 1`,
  },
  rent_payment_mismatch: {
    title: 'Instalments whose amount_paid differs from the sum of successful payments',
    sql: `SELECT s.id AS schedule_id, s.amount_paid, COALESCE(sum(p.amount) FILTER (WHERE p.status = 'succeeded'),0) AS payments_total
            FROM rent_schedules s LEFT JOIN payments p ON p.rent_schedule_id = s.id GROUP BY s.id HAVING s.amount_paid <> COALESCE(sum(p.amount) FILTER (WHERE p.status = 'succeeded'),0)`,
    repair: `UPDATE rent_schedules s SET amount_paid = x.total,
               status = CASE WHEN x.total >= s.amount_due + s.late_fee THEN 'paid' WHEN s.status = 'overdue' THEN 'overdue' WHEN x.total > 0 THEN 'partially_paid' ELSE 'pending' END, updated_at = now()
               FROM (SELECT s2.id, COALESCE(sum(p.amount) FILTER (WHERE p.status = 'succeeded'),0) AS total FROM rent_schedules s2 LEFT JOIN payments p ON p.rent_schedule_id = s2.id GROUP BY s2.id) x
              WHERE x.id = s.id AND s.amount_paid <> x.total AND s.status <> 'waived'`,
  },
  document_exposure: {
    title: 'Unauthorized document access attempts (last 7 days; security signal, not confirmed exposure)',
    sql: `SELECT a.actor_id, u.full_name, a.entity_id AS document_id, a.created_at FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
           WHERE a.action = 'document.access_denied' AND a.created_at > now() - interval '7 days' ORDER BY a.created_at DESC LIMIT 50`,
  },
  failed_lease_workflow: {
    title: 'Leases stuck in the workflow (pending signature > 7 days, or signed but deposit unpaid)',
    sql: `SELECT l.id, l.status, l.signature_status, l.updated_at, d.status AS deposit_status FROM leases l LEFT JOIN deposits d ON d.lease_id = l.id
           WHERE (l.status = 'pending_signature' AND l.updated_at < now() - interval '7 days') OR (l.status = 'pending_signature' AND l.signature_status = 'signed' AND d.status = 'pending')`,
  },
  active_lease_integrity: {
    title: 'Active leases without a signature or units not marked occupied',
    sql: `SELECT l.id, l.signature_status, u.status AS unit_status FROM leases l JOIN units u ON u.id = l.unit_id
           WHERE l.status = 'active' AND l.start_date <= CURRENT_DATE AND (l.signature_status <> 'signed' OR u.status <> 'occupied')`,
  },
};

router.get('/incidents/diagnostics', wrap(async (_req, res) => {
  const out = [];
  for (const [key, c] of Object.entries(CHECKS)) {
    const { rows } = await query(c.sql);
    out.push({ key, title: c.title, healthy: rows.length === 0, count: rows.length, sample: rows.slice(0, 10), repairable: !!c.repair });
  }
  ok(res, out);
}));

router.post('/incidents/:key/repair', wrap(async (req, res) => {
  const c = CHECKS[req.params.key];
  if (!c || !c.repair) throw E.notFound('Repairable incident check');
  const r = await tx(async (db) => {
    const x = await db.query(c.repair);
    await audit(db, { actorId: req.user.id, action: 'incident.repaired', entityType: 'incident', entityId: req.params.key, details: { rows: x.rowCount }, requestId: req.id });
    return x.rowCount;
  });
  await cache.bust('listings:');
  ok(res, { repaired: r });
}));

// Simulate a controlled failure for incident drills (non-production only).
router.post('/incidents/simulate', wrap(async (req, res) => {
  if (process.env.NODE_ENV === 'production') throw E.forbidden('Incident simulation is disabled in production');
  const { scenario } = parse(z.object({ scenario: z.enum(['incorrect_availability', 'rent_payment_mismatch']) }), req.body);
  let affected = 0;
  if (scenario === 'incorrect_availability') {
    // Bypass the API guard to mimic a bad manual DB edit: publish a listing on an occupied unit.
    const r = await query(`UPDATE listings SET status = 'published' WHERE id = (SELECT l.id FROM listings l JOIN units u ON u.id = l.unit_id WHERE l.status = 'leased' AND u.status = 'occupied'
              AND NOT EXISTS (SELECT 1 FROM listings x WHERE x.unit_id = l.unit_id AND x.status IN ('published','paused')) LIMIT 1)`);
    affected = r.rowCount;
  } else {
    const r = await query(`UPDATE rent_schedules SET amount_paid = amount_paid - 1 WHERE id = (SELECT id FROM rent_schedules WHERE status = 'paid' AND amount_paid >= 1 LIMIT 1)`);
    affected = r.rowCount;
  }
  await cache.bust('listings:');
  await audit(null, { actorId: req.user.id, action: 'incident.simulated', entityType: 'incident', entityId: scenario, details: { affected }, requestId: req.id });
  ok(res, { scenario, affected });
}));

module.exports = router;
