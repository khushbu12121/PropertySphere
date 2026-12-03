// Applications, leases, rent schedules, deposits and payments.
const router = require('express').Router();
const { z } = require('zod');
const { query } = require('../lib/db');
const { ok, wrap, parse, pageParams, pageMeta, where } = require('../lib/http');
const { E } = require('../lib/errors');
const { requireRole } = require('../lib/auth');
const { loadLeaseCtx, assertLeaseRead, leaseVisibility, isLeaseManager } = require('../lib/access');
const svc = require('./lifecycle.service');
const money = require('./money.service');
const rent = require('../lib/rent');

const date = z.string().date();

// ───────── Applications ─────────
router.post('/applications', requireRole('prospect', 'tenant'), wrap(async (req, res) => {
  const b = parse(z.object({
    listingId: z.string().uuid(), monthlyIncome: z.number().nonnegative().max(1e9), occupantsCount: z.number().int().min(1).max(20),
    moveInDate: date, leaseMonths: z.number().int().min(1).max(60).default(11), message: z.string().max(2000).optional(),
  }), req.body);
  ok(res, await svc.submitApplication(req.user, b, req.id), 201);
}));

router.get('/applications', wrap(async (req, res) => {
  const p = pageParams(req.query);
  const w = where();
  if (req.user.role === 'owner') w.add('p.owner_id = ?', req.user.id);
  else if (req.user.role === 'broker') w.add('p.broker_id = ?', req.user.id);
  else if (req.user.role !== 'admin') w.add('a.applicant_id = ?', req.user.id);
  if (req.query.status) w.add('a.status = ?', req.query.status);
  if (req.query.listingId) w.add('a.listing_id = ?', req.query.listingId);
  const from = `FROM applications a JOIN listings l ON l.id = a.listing_id JOIN units u ON u.id = a.unit_id JOIN properties p ON p.id = u.property_id JOIN users ap ON ap.id = a.applicant_id`;
  const total = (await query(`SELECT count(*)::int n ${from} ${w.sql}`, w.params)).rows[0].n;
  const { rows } = await query(
    `SELECT a.*, l.title AS listing_title, l.asking_rent, p.name AS property_name, p.city, u.unit_number, ap.full_name AS applicant_name, ap.email AS applicant_email,
            round(a.monthly_income / NULLIF(l.asking_rent,0), 2) AS income_to_rent,
            (SELECT le.id FROM leases le WHERE le.application_id = a.id) AS lease_id
     ${from} ${w.sql} ORDER BY a.created_at DESC LIMIT ${p.limit} OFFSET ${p.offset}`, w.params);
  ok(res, rows, 200, pageMeta(p, total));
}));

router.post('/applications/:id/decision', wrap(async (req, res) => {
  const b = parse(z.object({ decision: z.enum(['under_review', 'approved', 'rejected', 'withdrawn']), note: z.string().max(500).optional() }), req.body);
  ok(res, await svc.decideApplication(req.user, req.params.id, b, req.id));
}));

// ───────── Leases ─────────
router.get('/leases', wrap(async (req, res) => {
  const p = pageParams(req.query);
  const w = where();
  leaseVisibility(req.user, w);
  if (req.query.status) w.add('l.status = ?', req.query.status);
  if (req.query.propertyId) w.add('p.id = ?', req.query.propertyId);
  const from = `FROM leases l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id JOIN users t ON t.id = l.tenant_id`;
  const total = (await query(`SELECT count(*)::int n ${from} ${w.sql}`, w.params)).rows[0].n;
  const { rows } = await query(
    `SELECT l.*, u.unit_number, p.id AS property_id, p.name AS property_name, p.city, p.image_url, t.full_name AS tenant_name, t.email AS tenant_email,
            (SELECT COALESCE(sum(s.amount_due + s.late_fee - s.amount_paid),0) FROM rent_schedules s WHERE s.lease_id = l.id AND s.status = 'overdue') AS arrears,
            (l.end_date - CURRENT_DATE) AS days_to_end
     ${from} ${w.sql} ORDER BY CASE l.status WHEN 'active' THEN 0 WHEN 'pending_signature' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, l.start_date DESC
     LIMIT ${p.limit} OFFSET ${p.offset}`, w.params);
  ok(res, rows, 200, pageMeta(p, total));
}));

router.get('/leases/:id', wrap(async (req, res) => {
  const l = await loadLeaseCtx({ query }, req.params.id);
  assertLeaseRead(req.user, l);
  const [tenant, occupants, schedules, deposit, payments, docs, chain] = await Promise.all([
    query(`SELECT id, full_name, email, phone FROM users WHERE id = $1`, [l.tenant_id]),
    query(`SELECT * FROM occupants WHERE lease_id = $1 ORDER BY is_primary DESC, created_at`, [l.id]),
    query(`SELECT * FROM rent_schedules WHERE lease_id = $1 ORDER BY period_start`, [l.id]),
    svc.chainDeposit({ query }, l.id),
    query(`SELECT * FROM payments WHERE lease_id = $1 ORDER BY created_at DESC`, [l.id]),
    query(`SELECT id, doc_type, file_name, visibility, size_bytes, created_at FROM documents WHERE lease_id = $1 ${isLeaseManager(req.user, l) ? '' : `AND visibility <> 'private'`} ORDER BY created_at DESC`, [l.id]),
    query(`SELECT id, status, start_date, end_date, monthly_rent FROM leases WHERE previous_lease_id = $1 OR id = $2 ORDER BY start_date`, [l.id, l.previous_lease_id]),
  ]);
  const s = schedules.rows;
  const summary = {
    totalDue: rent.round2(s.filter((x) => x.status !== 'waived').reduce((a, x) => a + Number(x.amount_due) + Number(x.late_fee), 0)),
    totalPaid: rent.round2(s.reduce((a, x) => a + Number(x.amount_paid), 0)),
    arrears: rent.round2(s.filter((x) => x.status === 'overdue').reduce((a, x) => a + rent.outstanding(x), 0)),
    nextDue: s.find((x) => ['pending', 'partially_paid', 'overdue'].includes(x.status)) || null,
  };
  ok(res, { ...l, canManage: isLeaseManager(req.user, l), tenant: tenant.rows[0], occupants: occupants.rows, schedules: s, deposit, payments: payments.rows, documents: docs.rows, related: chain.rows, summary });
}));

router.post('/leases', requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const b = parse(z.object({
    applicationId: z.string().uuid(), startDate: date.optional(), endDate: date.optional(),
    monthlyRent: z.number().positive().optional(), securityDeposit: z.number().nonnegative().optional(),
    occupants: z.array(z.object({ fullName: z.string().min(2).max(120), relationship: z.string().min(2).max(40) })).max(10).optional(),
  }), req.body);
  ok(res, await svc.createLease(req.user, b, req.id), 201);
}));

router.post('/leases/:id/send-for-signature', requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => ok(res, await svc.sendForSignature(req.user, req.params.id, req.id))));
router.post('/leases/:id/sign', wrap(async (req, res) => ok(res, await svc.tenantSign(req.user, req.params.id, req.id))));
router.post('/leases/:id/activate', requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => ok(res, await svc.activateLease(req.user, req.params.id, req.id))));
router.post('/leases/:id/renew', requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const b = parse(z.object({ months: z.number().int().min(1).max(60).optional(), endDate: date.optional(), monthlyRent: z.number().positive().optional(), escalationPercent: z.number().min(0).max(50).optional() }), req.body || {});
  ok(res, await svc.renewLease(req.user, req.params.id, b, req.id), 201);
}));
router.post('/leases/:id/terminate', requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const b = parse(z.object({ reason: z.string().trim().min(3).max(300), effectiveDate: date.optional() }), req.body);
  ok(res, await svc.terminateLease(req.user, req.params.id, b, req.id));
}));

// ───────── Rent schedules, arrears, payments, deposits ─────────
router.get('/rent-schedules', wrap(async (req, res) => {
  const p = pageParams(req.query);
  const w = where().add(`l.status NOT IN ('draft','pending_signature','cancelled')`);
  leaseVisibility(req.user, w);
  if (req.query.status) w.add('s.status = ?', req.query.status);
  if (req.query.leaseId) w.add('s.lease_id = ?', req.query.leaseId);
  if (req.query.dueBefore) w.add('s.due_date <= ?', req.query.dueBefore);
  const from = `FROM rent_schedules s JOIN leases l ON l.id = s.lease_id JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id JOIN users t ON t.id = l.tenant_id`;
  const total = (await query(`SELECT count(*)::int n ${from} ${w.sql}`, w.params)).rows[0].n;
  const { rows } = await query(
    `SELECT s.*, (s.amount_due + s.late_fee - s.amount_paid) AS outstanding, l.tenant_id, t.full_name AS tenant_name, p.name AS property_name, u.unit_number
     ${from} ${w.sql} ORDER BY s.due_date ${req.query.order === 'desc' ? 'DESC' : 'ASC'} LIMIT ${p.limit} OFFSET ${p.offset}`, w.params);
  ok(res, rows, 200, pageMeta(p, total));
}));

router.get('/rent/summary', wrap(async (req, res) => {
  const w = where().add(`l.status NOT IN ('draft','pending_signature','cancelled')`);
  leaseVisibility(req.user, w);
  const { rows } = await query(
    `SELECT COALESCE(sum(s.amount_paid),0) AS collected,
            COALESCE(sum(CASE WHEN s.status = 'overdue' THEN s.amount_due + s.late_fee - s.amount_paid END),0) AS arrears,
            COALESCE(sum(CASE WHEN s.status IN ('pending','partially_paid') AND s.due_date <= CURRENT_DATE + 30 THEN s.amount_due - s.amount_paid END),0) AS due_next_30,
            count(*) FILTER (WHERE s.status = 'overdue')::int AS overdue_count
       FROM rent_schedules s JOIN leases l ON l.id = s.lease_id JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id ${w.sql}`, w.params);
  const monthly = await query(
    `SELECT to_char(date_trunc('month', pay.created_at), 'YYYY-MM') AS month, sum(pay.amount) FILTER (WHERE pay.kind = 'rent') AS rent, sum(pay.amount) FILTER (WHERE pay.kind = 'deposit') AS deposits
       FROM payments pay JOIN leases l ON l.id = pay.lease_id JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id
       ${w.sql ? w.sql + ' AND' : 'WHERE'} pay.status = 'succeeded' AND pay.created_at > now() - interval '12 months' GROUP BY 1 ORDER BY 1`, w.params);
  ok(res, { ...rows[0], monthly: monthly.rows.map((m) => ({ month: m.month, rent: Number(m.rent || 0), deposits: Number(m.deposits || 0) })) });
}));

router.get('/payments', wrap(async (req, res) => {
  const p = pageParams(req.query);
  const w = where();
  leaseVisibility(req.user, w);
  if (req.query.leaseId) w.add('pay.lease_id = ?', req.query.leaseId);
  if (req.query.kind) w.add('pay.kind = ?', req.query.kind);
  if (req.query.status) w.add('pay.status = ?', req.query.status);
  const from = `FROM payments pay JOIN leases l ON l.id = pay.lease_id JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id JOIN users t ON t.id = pay.payer_id`;
  const total = (await query(`SELECT count(*)::int n ${from} ${w.sql}`, w.params)).rows[0].n;
  const { rows } = await query(`SELECT pay.*, t.full_name AS payer_name, p.name AS property_name, u.unit_number ${from} ${w.sql} ORDER BY pay.created_at DESC LIMIT ${p.limit} OFFSET ${p.offset}`, w.params);
  ok(res, rows, 200, pageMeta(p, total));
}));

const idemKey = (req) => {
  const k = req.get('Idempotency-Key');
  if (!k || !/^[A-Za-z0-9_\-:.]{8,100}$/.test(k)) throw E.badRequest('A valid Idempotency-Key header (8-100 chars) is required for payments');
  return k;
};
const method = z.enum(['upi', 'card', 'bank_transfer', 'cash']);
const amount = z.number().positive().max(1e8).refine((n) => Math.round(n * 100) === n * 100 || Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'At most 2 decimal places');

async function respondPayment(res, r) {
  if (r.payment.status === 'failed') {
    return res.status(402).json({ success: false, error: { code: 'PAYMENT_DECLINED', message: `Payment declined by the sandbox gateway (${r.payment.failure_reason})`, details: { paymentId: r.payment.id, replayed: r.replayed } }, requestId: res.req.id });
  }
  res.set('Idempotent-Replayed', String(r.replayed));
  return ok(res, { ...r.payment, replayed: r.replayed }, r.replayed ? 200 : 201);
}

router.post('/payments/rent', wrap(async (req, res) => {
  const key = idemKey(req);
  const b = parse(z.object({ scheduleId: z.string().uuid(), amount, method }), req.body);
  await respondPayment(res, await money.payRent(req.user, b, key, req.id));
}));

router.post('/payments/deposit', wrap(async (req, res) => {
  const key = idemKey(req);
  const b = parse(z.object({ depositId: z.string().uuid(), amount, method }), req.body);
  await respondPayment(res, await money.payDeposit(req.user, b, key, req.id));
}));

router.get('/deposits', wrap(async (req, res) => {
  const w = where();
  leaseVisibility(req.user, w);
  if (req.query.status) w.add('d.status = ?', req.query.status);
  const { rows } = await query(
    `SELECT d.*, l.status AS lease_status, l.tenant_id, l.start_date, l.end_date, t.full_name AS tenant_name, p.name AS property_name, u.unit_number
       FROM deposits d JOIN leases l ON l.id = d.lease_id JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id JOIN users t ON t.id = l.tenant_id
       ${w.sql} ORDER BY d.created_at DESC LIMIT 200`, w.params);
  ok(res, rows);
}));

router.post('/deposits/:id/settle', requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const b = parse(z.object({ deductions: z.number().nonnegative(), reason: z.string().max(300).optional() }), req.body);
  ok(res, await money.settleDeposit(req.user, req.params.id, b, req.id));
}));

module.exports = router;
