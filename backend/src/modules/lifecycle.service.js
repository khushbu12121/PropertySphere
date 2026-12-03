// Rental lifecycle engine: application → approval → lease draft → e-signature → deposit → activation → rent → renewal/termination.
// Every state change runs in a transaction with row locks; the database adds a final guard (exclusion constraint on active leases).
const { tx, query } = require('../lib/db');
const { E } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { notify } = require('../lib/notify');
const { canManageProperty, loadLeaseCtx, assertLeaseManage } = require('../lib/access');
const rent = require('../lib/rent');
const esign = require('../integrations/esign');
const cache = require('../lib/cache');

const APP_FLOW = { submitted: ['under_review', 'approved', 'rejected', 'withdrawn'], under_review: ['approved', 'rejected', 'withdrawn'], approved: [], rejected: [], withdrawn: [] };

async function lockListingCtx(db, listingId) {
  const { rows } = await db.query(
    `SELECT l.*, u.status AS unit_status, u.property_id, u.monthly_rent, u.security_deposit, p.owner_id, p.broker_id, p.name AS property_name
       FROM listings l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id WHERE l.id = $1 FOR UPDATE OF l`, [listingId]);
  if (!rows[0]) throw E.notFound('Listing');
  return rows[0];
}

async function loadApplication(db, id, lock = false) {
  const { rows } = await db.query(
    `SELECT a.*, p.owner_id, p.broker_id, l.title AS listing_title, l.asking_rent, u.security_deposit, u.status AS unit_status
       FROM applications a JOIN listings l ON l.id = a.listing_id JOIN units u ON u.id = a.unit_id JOIN properties p ON p.id = u.property_id
      WHERE a.id = $1 ${lock ? 'FOR UPDATE OF a' : ''}`, [id]);
  if (!rows[0]) throw E.notFound('Application');
  return rows[0];
}

// ───────────── Applications ─────────────
async function submitApplication(user, b, requestId) {
  return tx(async (db) => {
    const l = await lockListingCtx(db, b.listingId);
    if (l.status !== 'published' || l.unit_status !== 'vacant') throw E.conflict('LISTING_UNAVAILABLE', 'This listing is not open for applications');
    if (b.moveInDate < rent.today()) throw E.unprocessable('INVALID_DATE', 'Move-in date cannot be in the past');
    if (b.moveInDate < l.available_from) throw E.unprocessable('INVALID_DATE', `Unit is available from ${l.available_from}`);
    // Friendly pre-check; the partial unique index is the race-proof guard.
    const dup = await db.query(`SELECT id, status FROM applications WHERE listing_id = $1 AND applicant_id = $2 AND status IN ('submitted','under_review','approved')`, [l.id, user.id]);
    if (dup.rows[0]) throw E.conflict('DUPLICATE_APPLICATION', 'You already have an active application for this listing', { applicationId: dup.rows[0].id, status: dup.rows[0].status });
    const { rows } = await db.query(
      `INSERT INTO applications (listing_id, unit_id, applicant_id, monthly_income, occupants_count, move_in_date, lease_months, message)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [l.id, l.unit_id, user.id, b.monthlyIncome, b.occupantsCount, b.moveInDate, b.leaseMonths, b.message || null]);
    await notify(db, l.broker_id || l.owner_id, { type: 'application.new', title: 'New rental application', body: `${user.full_name} applied for ${l.title}`, link: '/applications', email: true });
    await audit(db, { actorId: user.id, action: 'application.submitted', entityType: 'application', entityId: rows[0].id, requestId });
    return rows[0];
  });
}

async function decideApplication(user, id, { decision, note }, requestId) {
  return tx(async (db) => {
    const a = await loadApplication(db, id, true);
    const isApplicant = a.applicant_id === user.id;
    if (decision === 'withdrawn' ? !isApplicant : !canManageProperty(user, a)) throw E.forbidden();
    if (!APP_FLOW[a.status].includes(decision)) throw E.conflict('INVALID_TRANSITION', `Application cannot move from ${a.status} to ${decision}`);

    if (decision === 'approved') {
      // Approval reserves the unit for this applicant. It does NOT create a tenancy (needs lease + signature + deposit + activation).
      const unit = (await db.query(`SELECT * FROM units WHERE id = $1 FOR UPDATE`, [a.unit_id])).rows[0];
      if (unit.status !== 'vacant') throw E.conflict('UNIT_NOT_AVAILABLE', `Unit is ${unit.status}; another applicant may already have been approved`);
      await db.query(`UPDATE units SET status = 'reserved', updated_at = now() WHERE id = $1`, [a.unit_id]);
      // Listing is paused while the unit is reserved so it never shows as available (incorrect-availability guard).
      const pl = await db.query(`UPDATE listings SET status = 'paused', updated_at = now() WHERE id = $1 AND status = 'published' RETURNING id`, [a.listing_id]);
      if (pl.rows[0]) await db.query(`INSERT INTO listing_history (listing_id, from_status, to_status, changed_by, note) VALUES ($1,'published','paused',$2,'unit reserved for approved applicant')`, [a.listing_id, user.id]);
      const others = await db.query(
        `UPDATE applications SET status = 'rejected', decision_note = 'Unit allocated to another applicant', decided_by = $2, decided_at = now(), updated_at = now()
          WHERE listing_id = $1 AND id <> $3 AND status IN ('submitted','under_review') RETURNING applicant_id`, [a.listing_id, user.id, a.id]);
      for (const o of others.rows) await notify(db, o.applicant_id, { type: 'application.rejected', title: 'Application update', body: `Your application for ${a.listing_title} was not successful.`, link: '/applications' });
    }
    const { rows } = await db.query(
      `UPDATE applications SET status = $2, decision_note = COALESCE($3, decision_note), decided_by = CASE WHEN $2 IN ('approved','rejected') THEN $4::uuid ELSE decided_by END,
              decided_at = CASE WHEN $2 IN ('approved','rejected') THEN now() ELSE decided_at END, updated_at = now() WHERE id = $1 RETURNING *`,
      [a.id, decision, note || null, user.id]);
    if (!isApplicant) await notify(db, a.applicant_id, { type: `application.${decision}`, title: `Application ${decision.replace('_', ' ')}`, body: `Your application for ${a.listing_title} is now ${decision.replace('_', ' ')}.${note ? ' Note: ' + note : ''}`, link: '/applications', email: decision !== 'under_review' });
    await audit(db, { actorId: user.id, action: `application.${decision}`, entityType: 'application', entityId: a.id, details: { from: a.status, note }, requestId });
    return rows[0];
  }).finally(() => cache.bust('listings:'));
}

// ───────────── Leases ─────────────
async function assertNoActiveOverlap(db, unitId, start, end, excludeId) {
  const { rows } = await db.query(
    `SELECT id, start_date, end_date FROM leases WHERE unit_id = $1 AND status = 'active' AND id IS DISTINCT FROM $4
        AND daterange(start_date, end_date, '[]') && daterange($2::date, $3::date, '[]') LIMIT 1`, [unitId, start, end, excludeId || null]);
  if (rows[0]) throw E.conflict('LEASE_OVERLAP', 'This unit already has an active lease that overlaps these dates', { conflictingLeaseId: rows[0].id, start: rows[0].start_date, end: rows[0].end_date });
}

async function createLease(user, b, requestId) {
  return tx(async (db) => {
    const a = await loadApplication(db, b.applicationId, true);
    if (!canManageProperty(user, a)) throw E.forbidden();
    if (a.status !== 'approved') throw E.conflict('APPLICATION_NOT_APPROVED', 'A lease can only be created from an approved application');
    const start = b.startDate || a.move_in_date;
    const end = b.endDate || rent.fmt(rent.addDays(rent.addMonths(rent.parseDate(start), a.lease_months), -1));
    if (end <= start) throw E.unprocessable('INVALID_DATES', 'End date must be after start date');
    await db.query(`SELECT 1 FROM units WHERE id = $1 FOR UPDATE`, [a.unit_id]);
    await assertNoActiveOverlap(db, a.unit_id, start, end);
    const monthly = b.monthlyRent ?? a.asking_rent;
    const deposit = b.securityDeposit ?? a.security_deposit;
    const { rows } = await db.query(
      `INSERT INTO leases (unit_id, tenant_id, application_id, start_date, end_date, monthly_rent, security_deposit, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [a.unit_id, a.applicant_id, a.id, start, end, monthly, deposit, user.id]);
    const lease = rows[0];
    await db.query(`INSERT INTO deposits (lease_id, amount) VALUES ($1,$2)`, [lease.id, deposit]);
    const tenant = (await db.query(`SELECT full_name FROM users WHERE id = $1`, [a.applicant_id])).rows[0];
    await db.query(`INSERT INTO occupants (lease_id, full_name, relationship, is_primary) VALUES ($1,$2,'self',TRUE)`, [lease.id, tenant.full_name]);
    for (const o of b.occupants || []) await db.query(`INSERT INTO occupants (lease_id, full_name, relationship) VALUES ($1,$2,$3)`, [lease.id, o.fullName, o.relationship]);
    await notify(db, a.applicant_id, { type: 'lease.draft', title: 'Lease drafted', body: `A lease draft for ${a.listing_title} (${start} → ${end}) has been prepared.`, link: '/leases' });
    await audit(db, { actorId: user.id, action: 'lease.created', entityType: 'lease', entityId: lease.id, details: { applicationId: a.id, start, end }, requestId });
    return lease;
  });
}

async function sendForSignature(user, leaseId, requestId) {
  return tx(async (db) => {
    const l = await loadLeaseCtx(db, leaseId, { lock: true });
    assertLeaseManage(user, l);
    if (l.status !== 'draft') throw E.conflict('INVALID_TRANSITION', `Lease in status ${l.status} cannot be sent for signature`);
    const tenant = (await db.query(`SELECT email FROM users WHERE id = $1`, [l.tenant_id])).rows[0];
    const env = esign.createEnvelope({ leaseId: l.id, signerEmail: tenant.email });
    const { rows } = await db.query(
      `UPDATE leases SET status = 'pending_signature', signature_status = 'sent', esign_envelope_id = $2, updated_at = now() WHERE id = $1 RETURNING *`, [l.id, env.envelopeId]);
    await notify(db, l.tenant_id, { type: 'lease.signature_requested', title: 'Please sign your lease', body: `Your lease for ${l.property_name} unit ${l.unit_number} is ready for e-signature (sandbox, not legally binding).`, link: '/leases', email: true });
    await audit(db, { actorId: user.id, action: 'lease.sent_for_signature', entityType: 'lease', entityId: l.id, details: { envelopeId: env.envelopeId, provider: esign.name }, requestId });
    return rows[0];
  });
}

// Processes an e-sign completion event exactly once (webhook de-duplication by provider event id).
async function applyEsignCompletion(event, actorId, requestId) {
  return tx(async (db) => {
    const ins = await db.query(
      `INSERT INTO webhook_events (provider, event_id, event_type, payload) VALUES ('esign-sandbox',$1,$2,$3) ON CONFLICT DO NOTHING RETURNING id`,
      [event.id, event.type, event]);
    if (!ins.rows[0]) return { duplicate: true };
    if (event.type !== 'envelope.completed') return { ignored: true };
    const { rows } = await db.query(`SELECT * FROM leases WHERE id = $1 AND esign_envelope_id = $2 FOR UPDATE`, [event.data.leaseId, event.data.envelopeId]);
    const l = rows[0];
    if (!l) throw E.notFound('Lease for envelope');
    if (l.signature_status === 'signed') return { lease: l, alreadySigned: true };
    if (l.status !== 'pending_signature') throw E.conflict('INVALID_TRANSITION', `Lease in status ${l.status} cannot be signed`);
    const upd = await db.query(`UPDATE leases SET signature_status = 'signed', signed_at = now(), updated_at = now() WHERE id = $1 RETURNING *`, [l.id]);
    await audit(db, { actorId, action: 'lease.signed', entityType: 'lease', entityId: l.id, details: { envelopeId: l.esign_envelope_id, sandbox: true }, requestId });
    const ctx = await loadLeaseCtx(db, l.id);
    await notify(db, ctx.broker_id || ctx.owner_id, { type: 'lease.signed', title: 'Lease signed', body: `The tenant signed the lease for ${ctx.property_name} unit ${ctx.unit_number}. Activate once the deposit is received.`, link: '/leases' });
    return { lease: upd.rows[0] };
  });
}

async function tenantSign(user, leaseId, requestId) {
  const l = await loadLeaseCtx({ query }, leaseId);
  if (l.tenant_id !== user.id) throw E.forbidden('Only the tenant named on the lease can sign it');
  if (l.status !== 'pending_signature' || l.signature_status !== 'sent') throw E.conflict('INVALID_TRANSITION', 'This lease is not awaiting your signature');
  const r = await applyEsignCompletion(esign.completionEvent(l.esign_envelope_id, l.id), user.id, requestId);
  return r.lease;
}

// Deposit for a lease chain lives on the first lease of the chain (renewals carry it forward).
async function chainDeposit(db, leaseId) {
  const { rows } = await db.query(
    `WITH RECURSIVE chain AS (SELECT id, previous_lease_id FROM leases WHERE id = $1
       UNION ALL SELECT l.id, l.previous_lease_id FROM leases l JOIN chain c ON l.id = c.previous_lease_id)
     SELECT d.* FROM deposits d JOIN chain c ON c.id = d.lease_id LIMIT 1`, [leaseId]);
  return rows[0] || null;
}

async function activateLease(user, leaseId, requestId) {
  const result = await tx(async (db) => {
    const l = await loadLeaseCtx(db, leaseId, { lock: true });
    assertLeaseManage(user, l);
    if (l.status !== 'pending_signature') throw E.conflict('INVALID_TRANSITION', `Lease in status ${l.status} cannot be activated`);
    // Capstone rule: approval + contract completion are mandatory before a tenancy becomes active.
    if (l.application_id) {
      const app = (await db.query(`SELECT status FROM applications WHERE id = $1`, [l.application_id])).rows[0];
      if (!app || app.status !== 'approved') throw E.conflict('APPLICATION_NOT_APPROVED', 'The rental application must be approved before activation');
    } else if (!l.previous_lease_id) {
      throw E.conflict('APPLICATION_NOT_APPROVED', 'A lease must originate from an approved application or a renewal');
    }
    if (l.signature_status !== 'signed') throw E.conflict('SIGNATURE_REQUIRED', 'The lease must be signed by the tenant before activation');
    const dep = await chainDeposit(db, l.id);
    if (Number(l.security_deposit) > 0 && (!dep || dep.status !== 'held'))
      throw E.conflict('DEPOSIT_REQUIRED', 'The security deposit must be received before activation');
    if (l.end_date < rent.today()) throw E.conflict('LEASE_EXPIRED', 'Cannot activate a lease whose end date has passed');
    await db.query(`SELECT 1 FROM units WHERE id = $1 FOR UPDATE`, [l.unit_id]);
    await assertNoActiveOverlap(db, l.unit_id, l.start_date, l.end_date, l.id);

    const { rows } = await db.query(`UPDATE leases SET status = 'active', activated_at = now(), updated_at = now() WHERE id = $1 RETURNING *`, [l.id]);
    await db.query(`UPDATE units SET status = 'occupied', updated_at = now() WHERE id = $1`, [l.unit_id]);
    if (l.application_id) {
      const lst = (await db.query(`SELECT l.id, l.status FROM listings l JOIN applications a ON a.listing_id = l.id WHERE a.id = $1 FOR UPDATE OF l`, [l.application_id])).rows[0];
      if (lst && lst.status !== 'leased') {
        await db.query(`UPDATE listings SET status = 'leased', updated_at = now() WHERE id = $1`, [lst.id]);
        await db.query(`INSERT INTO listing_history (listing_id, from_status, to_status, changed_by, note) VALUES ($1,$2,'leased',$3,'lease activated')`, [lst.id, lst.status, user.id]);
      }
    }
    const schedule = rent.buildRentSchedule(l.start_date, l.end_date, Number(l.monthly_rent));
    for (const s of schedule) {
      await db.query(`INSERT INTO rent_schedules (lease_id, period_start, period_end, due_date, amount_due) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (lease_id, period_start) DO NOTHING`,
        [l.id, s.period_start, s.period_end, s.due_date, s.amount_due]);
    }
    // Prospect becomes an active tenant only now — never at application or approval time.
    await db.query(`UPDATE users SET role_id = (SELECT id FROM roles WHERE code = 'tenant'), updated_at = now()
                     WHERE id = $1 AND role_id = (SELECT id FROM roles WHERE code = 'prospect')`, [l.tenant_id]);
    await notify(db, l.tenant_id, { type: 'lease.activated', title: 'Your lease is active', body: `Welcome home! Lease for ${l.property_name} unit ${l.unit_number} is active from ${l.start_date}. ${schedule.length} rent instalments scheduled.`, link: '/leases', email: true });
    await audit(db, { actorId: user.id, action: 'lease.activated', entityType: 'lease', entityId: l.id, details: { instalments: schedule.length }, requestId });
    return rows[0];
  });
  await cache.bust('listings:');
  return result;
}

async function renewLease(user, leaseId, b, requestId) {
  return tx(async (db) => {
    const l = await loadLeaseCtx(db, leaseId, { lock: true });
    assertLeaseManage(user, l);
    if (l.status !== 'active') throw E.conflict('INVALID_TRANSITION', 'Only active leases can be renewed');
    const start = rent.fmt(rent.addDays(rent.parseDate(l.end_date), 1));
    const end = b.endDate || rent.fmt(rent.addDays(rent.addMonths(rent.parseDate(start), b.months || 11), -1));
    if (end <= start) throw E.unprocessable('INVALID_DATES', 'Renewal end date must be after the current lease end date');
    const monthly = b.monthlyRent ?? rent.round2(Number(l.monthly_rent) * (1 + (b.escalationPercent ?? 5) / 100));
    const { rows } = await db.query(
      `INSERT INTO leases (unit_id, tenant_id, previous_lease_id, start_date, end_date, monthly_rent, security_deposit, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [l.unit_id, l.tenant_id, l.id, start, end, monthly, l.security_deposit, user.id]);
    await db.query(`INSERT INTO occupants (lease_id, full_name, relationship, is_primary) SELECT $1, full_name, relationship, is_primary FROM occupants WHERE lease_id = $2`, [rows[0].id, l.id]);
    await notify(db, l.tenant_id, { type: 'lease.renewal', title: 'Lease renewal offered', body: `Renewal ${start} → ${end} at ₹${monthly}/month has been drafted.`, link: '/leases' });
    await audit(db, { actorId: user.id, action: 'lease.renewal_created', entityType: 'lease', entityId: rows[0].id, details: { previousLeaseId: l.id, monthly }, requestId });
    return rows[0];
  });
}

async function terminateLease(user, leaseId, b, requestId) {
  const out = await tx(async (db) => {
    const l = await loadLeaseCtx(db, leaseId, { lock: true });
    assertLeaseManage(user, l);
    if (['draft', 'pending_signature'].includes(l.status)) {
      // Cancelling a not-yet-active lease releases the reservation.
      const { rows } = await db.query(`UPDATE leases SET status = 'cancelled', termination_reason = $2, terminated_at = now(), updated_at = now() WHERE id = $1 RETURNING *`, [l.id, b.reason]);
      if (!l.previous_lease_id) {
        const freed = await db.query(`UPDATE units SET status = 'vacant', updated_at = now() WHERE id = $1 AND status = 'reserved' RETURNING id`, [l.unit_id]);
        if (freed.rows[0] && l.application_id) {
          const rl = await db.query(`UPDATE listings SET status = 'published', published_at = now(), updated_at = now() WHERE id = (SELECT listing_id FROM applications WHERE id = $1) AND status = 'paused' RETURNING id`, [l.application_id]);
          if (rl.rows[0]) await db.query(`INSERT INTO listing_history (listing_id, from_status, to_status, changed_by, note) VALUES ($1,'paused','published',$2,'reservation released')`, [rl.rows[0].id, user.id]);
        }
      }
      if (l.application_id) await db.query(`UPDATE applications SET status = 'withdrawn', decision_note = 'Lease cancelled: ' || $2, updated_at = now() WHERE id = $1`, [l.application_id, b.reason]);
      await audit(db, { actorId: user.id, action: 'lease.cancelled', entityType: 'lease', entityId: l.id, details: b, requestId });
      return rows[0];
    }
    if (l.status !== 'active') throw E.conflict('INVALID_TRANSITION', `Lease in status ${l.status} cannot be terminated`);
    const eff = b.effectiveDate || rent.today();
    if (eff < l.start_date) throw E.unprocessable('INVALID_DATES', 'Termination date cannot be before the lease start date');
    const newEnd = eff < l.end_date ? eff : l.end_date;
    const { rows } = await db.query(
      `UPDATE leases SET status = 'terminated', end_date = GREATEST($2::date, start_date + 1), terminated_at = now(), termination_reason = $3, updated_at = now() WHERE id = $1 RETURNING *`,
      [l.id, newEnd, b.reason]);
    // Future instalments that have not been paid are waived; history is kept.
    await db.query(`UPDATE rent_schedules SET status = 'waived', updated_at = now() WHERE lease_id = $1 AND period_start > $2 AND amount_paid = 0`, [l.id, newEnd]);
    await db.query(`UPDATE leases SET status = 'cancelled', termination_reason = 'Parent lease terminated', updated_at = now() WHERE previous_lease_id = $1 AND status IN ('draft','pending_signature')`, [l.id]);
    await db.query(`UPDATE units SET status = 'vacant', updated_at = now() WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM leases WHERE unit_id = $1 AND status = 'active')`, [l.unit_id]);
    await notify(db, l.tenant_id, { type: 'lease.terminated', title: 'Lease terminated', body: `Your lease for ${l.property_name} unit ${l.unit_number} ends on ${newEnd}. Reason: ${b.reason}`, link: '/leases', email: true });
    await audit(db, { actorId: user.id, action: 'lease.terminated', entityType: 'lease', entityId: l.id, details: { ...b, newEnd }, requestId });
    return rows[0];
  });
  await cache.bust('listings:');
  return out;
}

module.exports = {
  submitApplication, decideApplication, loadApplication, createLease, sendForSignature, applyEsignCompletion, tenantSign,
  activateLease, renewLease, terminateLease, chainDeposit, assertNoActiveOverlap, APP_FLOW,
};
