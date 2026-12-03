const { app, request, login, as, uid, newProspect, vacantListing, activeLease, futureDate, query } = require('./helpers');

describe('rental lifecycle engine', () => {
  test('application → approval → lease → signature → deposit → activation (each gate enforced)', async () => {
    const ctx = await vacantListing();
    const p1 = await newProspect(); const p2 = await newProspect();
    const a1 = await as(p1.token).post('/api/v1/applications', { listingId: ctx.listingId, monthlyIncome: 100000, occupantsCount: 2, moveInDate: futureDate(5) });
    expect(a1.status).toBe(201);
    const a2 = await as(p2.token).post('/api/v1/applications', { listingId: ctx.listingId, monthlyIncome: 90000, occupantsCount: 1, moveInDate: futureDate(5) });

    // Duplicate application from the same applicant is rejected
    const dup = await as(p1.token).post('/api/v1/applications', { listingId: ctx.listingId, monthlyIncome: 100000, occupantsCount: 2, moveInDate: futureDate(6) });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_APPLICATION');

    // Lease cannot be created before approval
    const early = await ctx.owner.post('/api/v1/leases', { applicationId: a1.body.data.id });
    expect(early.body.error.code).toBe('APPLICATION_NOT_APPROVED');

    const ap = await ctx.owner.post(`/api/v1/applications/${a1.body.data.id}/decision`, { decision: 'approved', note: 'Good fit' });
    expect(ap.body.data.status).toBe('approved');
    // Approval is not a tenancy: unit is only reserved, applicant still a prospect, listing hidden
    const unit = (await query('SELECT status FROM units WHERE id = $1', [ctx.unitId])).rows[0];
    expect(unit.status).toBe('reserved');
    expect((await as(p1.token).get('/api/v1/auth/me')).body.data.role).toBe('prospect');
    expect((await query('SELECT status FROM applications WHERE id = $1', [a2.body.data.id])).rows[0].status).toBe('rejected');
    expect((await query('SELECT status FROM listings WHERE id = $1', [ctx.listingId])).rows[0].status).toBe('paused');

    const lease = await ctx.owner.post('/api/v1/leases', { applicationId: a1.body.data.id, occupants: [{ fullName: 'Partner Person', relationship: 'spouse' }] });
    expect(lease.status).toBe(201);
    const id = lease.body.data.id;
    expect(lease.body.data.status).toBe('draft');
    const second = await ctx.owner.post('/api/v1/leases', { applicationId: a1.body.data.id });
    expect(second.status).toBe(409);

    let act = await ctx.owner.post(`/api/v1/leases/${id}/activate`);
    expect(act.status).toBe(409); // still draft
    await ctx.owner.post(`/api/v1/leases/${id}/send-for-signature`).expect(200);
    act = await ctx.owner.post(`/api/v1/leases/${id}/activate`);
    expect(act.body.error.code).toBe('SIGNATURE_REQUIRED');

    await as(p2.token).post(`/api/v1/leases/${id}/sign`).expect(403); // only the named tenant can sign
    const signed = await as(p1.token).post(`/api/v1/leases/${id}/sign`);
    expect(signed.body.data.signature_status).toBe('signed');
    act = await ctx.owner.post(`/api/v1/leases/${id}/activate`);
    expect(act.body.error.code).toBe('DEPOSIT_REQUIRED');

    const dep = (await query('SELECT * FROM deposits WHERE lease_id = $1', [id])).rows[0];
    const pay = await request(app).post('/api/v1/payments/deposit').set('Authorization', `Bearer ${p1.token}`).set('Idempotency-Key', `dep-${uid()}xx`)
      .send({ depositId: dep.id, amount: dep.amount, method: 'upi' });
    expect(pay.status).toBe(201);

    act = await ctx.owner.post(`/api/v1/leases/${id}/activate`);
    expect(act.status).toBe(200);
    expect(act.body.data.status).toBe('active');
    const schedules = (await query('SELECT * FROM rent_schedules WHERE lease_id = $1 ORDER BY period_start', [id])).rows;
    expect(schedules).toHaveLength(11);
    expect(schedules[0].amount_due).toBe(30000);
    expect((await query('SELECT status FROM units WHERE id = $1', [ctx.unitId])).rows[0].status).toBe('occupied');
    expect((await query('SELECT status FROM listings WHERE id = $1', [ctx.listingId])).rows[0].status).toBe('leased');
    expect((await as(p1.token).get('/api/v1/auth/me')).body.data.role).toBe('tenant');
    const occupants = (await query('SELECT count(*)::int n FROM occupants WHERE lease_id = $1', [id])).rows[0].n;
    expect(occupants).toBe(2);
    // Re-activation is rejected
    expect((await ctx.owner.post(`/api/v1/leases/${id}/activate`)).status).toBe(409);
  });

  test('overlapping active leases on the same unit are rejected (API check and DB constraint)', async () => {
    const L = await activeLease();
    const lease = (await query('SELECT * FROM leases WHERE id = $1', [L.leaseId])).rows[0];
    const other = await newProspect();
    // Craft a second signed lease for the same unit with overlapping dates (bypassing the reserved-unit guard)
    const ins = await query(
      `INSERT INTO leases (unit_id, tenant_id, previous_lease_id, start_date, end_date, monthly_rent, security_deposit, status, signature_status, created_by)
       VALUES ($1,$2,$3,$4::date + 30, $5::date + 30, 30000, 0, 'pending_signature', 'signed', $2) RETURNING id`,
      [lease.unit_id, other.id, L.leaseId, lease.start_date, lease.end_date]);
    const r = await L.owner.post(`/api/v1/leases/${ins.rows[0].id}/activate`);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('LEASE_OVERLAP');

    // Even a direct write cannot create the overlap: the exclusion constraint rejects it
    await expect(query(`UPDATE leases SET status = 'active' WHERE id = $1`, [ins.rows[0].id])).rejects.toMatchObject({ code: '23P01' });
  });

  test('concurrent activation of two overlapping leases: exactly one wins', async () => {
    const ctx = await vacantListing();
    const t1 = await newProspect(); const t2 = await newProspect();
    const mk = (t) => query(
      `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, monthly_rent, security_deposit, status, signature_status, created_by, previous_lease_id)
       VALUES ($1,$2,CURRENT_DATE + 1, CURRENT_DATE + 200, 30000, 0, 'pending_signature', 'signed', $2, NULL) RETURNING id`, [ctx.unitId, t.id]);
    const [l1, l2] = [(await mk(t1)).rows[0].id, (await mk(t2)).rows[0].id];
    // Mark them as renewals of nothing → give them an approved application to satisfy the approval gate
    for (const [lid, t] of [[l1, t1], [l2, t2]]) {
      const a = await query(`INSERT INTO applications (listing_id, unit_id, applicant_id, status, monthly_income, move_in_date) VALUES ($1,$2,$3,'approved',1,CURRENT_DATE + 1) RETURNING id`, [ctx.listingId, ctx.unitId, t.id]);
      await query('UPDATE leases SET application_id = $2 WHERE id = $1', [lid, a.rows[0].id]);
    }
    const results = await Promise.all([l1, l2].map((id) => ctx.owner.post(`/api/v1/leases/${id}/activate`)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    const active = (await query(`SELECT count(*)::int n FROM leases WHERE unit_id = $1 AND status = 'active'`, [ctx.unitId])).rows[0].n;
    expect(active).toBe(1);
  });

  test('renewal creates a non-overlapping successor; duplicates rejected; activation chain works', async () => {
    const L = await activeLease({ months: 6 });
    const lease = (await query('SELECT * FROM leases WHERE id = $1', [L.leaseId])).rows[0];
    const r = await L.owner.post(`/api/v1/leases/${L.leaseId}/renew`, { months: 12, escalationPercent: 10 });
    expect(r.status).toBe(201);
    const nextStart = new Date(new Date(lease.end_date).getTime() + 86400000).toISOString().slice(0, 10);
    expect(r.body.data.start_date).toBe(nextStart);
    expect(r.body.data.monthly_rent).toBe(33000);
    expect(r.body.data.previous_lease_id).toBe(L.leaseId);
    const again = await L.owner.post(`/api/v1/leases/${L.leaseId}/renew`, {});
    expect(again.body.error.code).toBe('RENEWAL_EXISTS');

    await L.owner.post(`/api/v1/leases/${r.body.data.id}/send-for-signature`).expect(200);
    await L.prospect.post(`/api/v1/leases/${r.body.data.id}/sign`).expect(200);
    // Deposit carries over from the original lease
    const act = await L.owner.post(`/api/v1/leases/${r.body.data.id}/activate`);
    expect(act.status).toBe(200);
    expect((await query(`SELECT count(*)::int n FROM leases WHERE unit_id = $1 AND status = 'active'`, [lease.unit_id])).rows[0].n).toBe(2);
  });

  test('termination waives future instalments and frees the unit; cancellation releases a reservation', async () => {
    const L = await activeLease({ startInDays: 1 });
    const t = await L.owner.post(`/api/v1/leases/${L.leaseId}/terminate`, { reason: 'Mutual agreement', effectiveDate: futureDate(40) });
    expect(t.body.data.status).toBe('terminated');
    const waived = (await query(`SELECT count(*)::int n FROM rent_schedules WHERE lease_id = $1 AND status = 'waived'`, [L.leaseId])).rows[0].n;
    expect(waived).toBe(9);
    expect((await query('SELECT status FROM units WHERE id = $1', [L.unitId])).rows[0].status).toBe('vacant');
    await L.prospect.post(`/api/v1/leases/${L.leaseId}/terminate`, { reason: 'tenant tries' }).expect(403);

    // Cancel a draft lease → reservation released, listing republished
    const ctx = await vacantListing();
    const p = await newProspect();
    const a = await as(p.token).post('/api/v1/applications', { listingId: ctx.listingId, monthlyIncome: 1, occupantsCount: 1, moveInDate: futureDate(3) });
    await ctx.owner.post(`/api/v1/applications/${a.body.data.id}/decision`, { decision: 'approved' });
    const d = await ctx.owner.post('/api/v1/leases', { applicationId: a.body.data.id });
    const c = await ctx.owner.post(`/api/v1/leases/${d.body.data.id}/terminate`, { reason: 'Applicant backed out' });
    expect(c.body.data.status).toBe('cancelled');
    expect((await query('SELECT status FROM units WHERE id = $1', [ctx.unitId])).rows[0].status).toBe('vacant');
    expect((await query('SELECT status FROM listings WHERE id = $1', [ctx.listingId])).rows[0].status).toBe('published');
  });

  test('application validation and state machine', async () => {
    const ctx = await vacantListing();
    const p = await newProspect();
    const past = await as(p.token).post('/api/v1/applications', { listingId: ctx.listingId, monthlyIncome: 1, occupantsCount: 1, moveInDate: '2020-01-01' });
    expect(past.body.error.code).toBe('INVALID_DATE');
    const bad = await as(p.token).post('/api/v1/applications', { listingId: 'not-a-uuid', monthlyIncome: -5 });
    expect(bad.status).toBe(422);
    const a = await as(p.token).post('/api/v1/applications', { listingId: ctx.listingId, monthlyIncome: 1, occupantsCount: 1, moveInDate: futureDate(3) });
    await ctx.owner.post(`/api/v1/applications/${a.body.data.id}/decision`, { decision: 'rejected', note: 'Income too low' }).expect(200);
    const re = await ctx.owner.post(`/api/v1/applications/${a.body.data.id}/decision`, { decision: 'approved' });
    expect(re.body.error.code).toBe('INVALID_TRANSITION');
    // After rejection the applicant may re-apply (duplicate guard only covers live applications)
    const again = await as(p.token).post('/api/v1/applications', { listingId: ctx.listingId, monthlyIncome: 2, occupantsCount: 1, moveInDate: futureDate(4) });
    expect(again.status).toBe(201);
    const owner2 = as(await login('owner2'));
    await owner2.post(`/api/v1/applications/${again.body.data.id}/decision`, { decision: 'approved' }).expect(403);
  });

  test('concurrent duplicate applications: only one is stored', async () => {
    const ctx = await vacantListing();
    const p = await newProspect();
    const body = { listingId: ctx.listingId, monthlyIncome: 5, occupantsCount: 1, moveInDate: futureDate(3) };
    const rs = await Promise.all([1, 2, 3, 4].map(() => as(p.token).post('/api/v1/applications', body)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(3);
  });
});
