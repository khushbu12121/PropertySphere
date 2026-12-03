// Rent, deposits and payments. Payments are idempotent per (payer, Idempotency-Key):
// a repeated request returns the original result and can never create a second payment.
const crypto = require('crypto');
const { tx, query } = require('../lib/db');
const { E } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { notify } = require('../lib/notify');
const { loadLeaseCtx, isLeaseManager } = require('../lib/access');
const rent = require('../lib/rent');
const gateway = require('../integrations/payments');
const config = require('../config');

const requestHash = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');

async function findReplay(db, payerId, key, hash) {
  const { rows } = await db.query(`SELECT * FROM payments WHERE payer_id = $1 AND idempotency_key = $2`, [payerId, key]);
  if (!rows[0]) return null;
  if (rows[0].request_hash !== hash) throw E.conflict('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different payment request');
  return rows[0];
}

// Who may pay: the tenant on the lease; managers may record offline (cash/bank) payments on the tenant's behalf.
function assertCanPay(user, lease, method) {
  if (lease.tenant_id === user.id) return;
  if (isLeaseManager(user, lease) && ['cash', 'bank_transfer'].includes(method)) return;
  throw E.forbidden('Only the tenant can pay online; managers may record cash or bank transfers');
}

async function payRent(user, { scheduleId, amount, method }, idempotencyKey, requestId) {
  const hash = requestHash({ scheduleId, amount, method });
  return tx(async (db) => {
    // Lock the instalment first: concurrent requests (even with the same key) serialise here.
    const { rows } = await db.query(`SELECT * FROM rent_schedules WHERE id = $1 FOR UPDATE`, [scheduleId]);
    const s = rows[0];
    if (!s) throw E.notFound('Rent instalment');
    const lease = await loadLeaseCtx(db, s.lease_id);
    assertCanPay(user, lease, method);
    const replay = await findReplay(db, user.id, idempotencyKey, hash);
    if (replay) return { payment: replay, replayed: true };
    if (['cancelled', 'draft', 'pending_signature'].includes(lease.status)) throw E.conflict('LEASE_NOT_ACTIVE', 'Rent can only be paid on an active or concluded lease');
    if (s.status === 'waived') throw E.conflict('INSTALMENT_WAIVED', 'This instalment has been waived');
    const owed = rent.outstanding(s);
    if (owed <= 0) throw E.conflict('ALREADY_PAID', 'This instalment is already fully paid');
    if (amount > owed) throw E.unprocessable('OVERPAYMENT', `Amount exceeds the outstanding balance of ${owed}`, { outstanding: owed });

    const charge = await gateway.charge({ amount, method, idempotencyKey });
    const ins = await db.query(
      `INSERT INTO payments (lease_id, rent_schedule_id, payer_id, kind, amount, method, status, provider, provider_ref, failure_reason, idempotency_key, request_hash)
       VALUES ($1,$2,$3,'rent',$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [lease.id, s.id, user.id, amount, method, charge.ok ? 'succeeded' : 'failed', gateway.name, charge.providerRef, charge.failureReason || null, idempotencyKey, hash]);
    if (charge.ok) {
      const paid = rent.round2(Number(s.amount_paid) + amount);
      const next = rent.statusAfterPayment({ ...s, amount_paid: paid }, rent.today());
      await db.query(`UPDATE rent_schedules SET amount_paid = $2, status = $3, updated_at = now() WHERE id = $1`, [s.id, paid, next]);
      await notify(db, lease.tenant_id, { type: 'payment.received', title: 'Rent payment received', body: `₹${amount} received for ${s.period_start} → ${s.period_end}. Ref ${charge.providerRef}`, link: '/payments', email: true });
    }
    await audit(db, { actorId: user.id, action: charge.ok ? 'payment.succeeded' : 'payment.failed', entityType: 'payment', entityId: ins.rows[0].id, details: { kind: 'rent', amount, scheduleId }, requestId });
    return { payment: ins.rows[0], replayed: false };
  });
}

async function payDeposit(user, { depositId, amount, method }, idempotencyKey, requestId) {
  const hash = requestHash({ depositId, amount, method });
  return tx(async (db) => {
    const { rows } = await db.query(`SELECT * FROM deposits WHERE id = $1 FOR UPDATE`, [depositId]);
    const d = rows[0];
    if (!d) throw E.notFound('Deposit');
    const lease = await loadLeaseCtx(db, d.lease_id);
    assertCanPay(user, lease, method);
    const replay = await findReplay(db, user.id, idempotencyKey, hash);
    if (replay) return { payment: replay, replayed: true };
    if (['cancelled', 'terminated', 'expired'].includes(lease.status)) throw E.conflict('LEASE_CLOSED', 'Deposits cannot be paid on a closed lease');
    if (d.status !== 'pending') throw E.conflict('DEPOSIT_NOT_PENDING', `Deposit is already ${d.status}`);
    const owed = rent.round2(Number(d.amount) - Number(d.amount_paid));
    if (amount > owed) throw E.unprocessable('OVERPAYMENT', `Amount exceeds the outstanding deposit of ${owed}`, { outstanding: owed });

    const charge = await gateway.charge({ amount, method, idempotencyKey });
    const ins = await db.query(
      `INSERT INTO payments (lease_id, deposit_id, payer_id, kind, amount, method, status, provider, provider_ref, failure_reason, idempotency_key, request_hash)
       VALUES ($1,$2,$3,'deposit',$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [lease.id, d.id, user.id, amount, method, charge.ok ? 'succeeded' : 'failed', gateway.name, charge.providerRef, charge.failureReason || null, idempotencyKey, hash]);
    if (charge.ok) {
      const paid = rent.round2(Number(d.amount_paid) + amount);
      const full = paid >= Number(d.amount);
      await db.query(`UPDATE deposits SET amount_paid = $2, status = $3, held_at = CASE WHEN $3 = 'held' THEN now() ELSE held_at END, updated_at = now() WHERE id = $1`,
        [d.id, paid, full ? 'held' : 'pending']);
      if (full) await notify(db, lease.broker_id || lease.owner_id, { type: 'deposit.held', title: 'Security deposit received', body: `Deposit of ₹${d.amount} received for ${lease.property_name} unit ${lease.unit_number}.`, link: '/payments' });
    }
    await audit(db, { actorId: user.id, action: charge.ok ? 'payment.succeeded' : 'payment.failed', entityType: 'payment', entityId: ins.rows[0].id, details: { kind: 'deposit', amount, depositId }, requestId });
    return { payment: ins.rows[0], replayed: false };
  });
}

// Settles a held deposit when the tenancy chain has ended: refund = paid − deductions.
async function settleDeposit(user, depositId, { deductions, reason }, requestId) {
  return tx(async (db) => {
    const { rows } = await db.query(`SELECT * FROM deposits WHERE id = $1 FOR UPDATE`, [depositId]);
    const d = rows[0];
    if (!d) throw E.notFound('Deposit');
    const lease = await loadLeaseCtx(db, d.lease_id);
    if (!isLeaseManager(user, lease)) throw E.forbidden();
    if (d.status !== 'held') throw E.conflict('DEPOSIT_NOT_HELD', `Deposit is ${d.status}; only held deposits can be settled`);
    const live = await db.query(
      `WITH RECURSIVE chain AS (SELECT id, status FROM leases WHERE id = $1 UNION ALL SELECT l.id, l.status FROM leases l JOIN chain c ON l.previous_lease_id = c.id)
       SELECT count(*)::int n FROM chain WHERE status IN ('active','pending_signature','draft')`, [lease.id]);
    if (live.rows[0].n > 0) throw E.conflict('TENANCY_ONGOING', 'The deposit can only be settled after the tenancy (including renewals) has ended');
    if (deductions > 0 && !reason) throw E.unprocessable('REASON_REQUIRED', 'A reason is required when deducting from a deposit');
    let s;
    try { s = rent.depositSettlement(Number(d.amount_paid), deductions); } catch (e) { throw E.unprocessable('INVALID_DEDUCTION', e.message); }
    const upd = await db.query(
      `UPDATE deposits SET deductions = $2, refunded_amount = $3, status = $4, deduction_reason = $5, settled_at = now(), updated_at = now() WHERE id = $1 RETURNING *`,
      [d.id, s.deductions, s.refunded_amount, s.status, reason || null]);
    await notify(db, lease.tenant_id, { type: 'deposit.settled', title: 'Deposit settled', body: `Refund ₹${s.refunded_amount}${s.deductions ? `, deductions ₹${s.deductions} (${reason})` : ''}.`, link: '/payments', email: true });
    await audit(db, { actorId: user.id, action: 'deposit.settled', entityType: 'deposit', entityId: d.id, details: s, requestId });
    return upd.rows[0];
  });
}

// Scheduled job: mark instalments overdue after the grace period and apply a one-time late fee.
async function markOverdue(today = rent.today()) {
  return tx(async (db) => {
    const { rows } = await db.query(
      `SELECT s.*, l.tenant_id FROM rent_schedules s JOIN leases l ON l.id = s.lease_id
        WHERE s.status IN ('pending','partially_paid') AND s.due_date + $2::int < $1::date FOR UPDATE OF s`, [today, config.rentGraceDays]);
    for (const s of rows) {
      if (!rent.isOverdue(s, today, config.rentGraceDays)) continue;
      const fee = Number(s.late_fee) > 0 ? Number(s.late_fee) : rent.lateFee(s.amount_due, config.lateFeePercent);
      await db.query(`UPDATE rent_schedules SET status = 'overdue', late_fee = $2, updated_at = now() WHERE id = $1`, [s.id, fee]);
      await notify(db, s.tenant_id, { type: 'rent.overdue', title: 'Rent overdue', body: `Rent due ${s.due_date} is overdue. A late fee of ₹${fee} has been applied.`, link: '/payments', email: true });
    }
    return rows.length;
  });
}

// Scheduled job: close leases past their end date and free the unit (unless a renewal is active).
async function expireLeases(today = rent.today()) {
  return tx(async (db) => {
    const { rows } = await db.query(`SELECT * FROM leases WHERE status = 'active' AND end_date < $1 FOR UPDATE`, [today]);
    for (const l of rows) {
      const succ = (await db.query(`SELECT id FROM leases WHERE previous_lease_id = $1 AND status = 'active'`, [l.id])).rows[0];
      await db.query(`UPDATE leases SET status = $2, updated_at = now() WHERE id = $1`, [l.id, succ ? 'renewed' : 'expired']);
      if (!succ) await db.query(`UPDATE units SET status = 'vacant', updated_at = now() WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM leases WHERE unit_id = $1 AND status = 'active')`, [l.unit_id]);
      await audit(db, { action: succ ? 'lease.renewed' : 'lease.expired', entityType: 'lease', entityId: l.id });
    }
    return rows.length;
  });
}

module.exports = { payRent, payDeposit, settleDeposit, markOverdue, expireLeases, requestHash, query };
