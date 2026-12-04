const {
  app,
  request,
  login,
  as,
  newProspect,
  vacantListing,
  futureDate,
  query,
  uid,
} = require('./helpers');

const diagnosticsUrl = '/api/v1/admin/incidents/diagnostics';

async function getDiagnostic(admin, key) {
  const response = await admin.get(diagnosticsUrl).expect(200);
  const item = response.body.data.find((entry) => entry.key === key);

  if (!item) {
    throw new Error(`Incident diagnostic not found: ${key}`);
  }

  return item;
}

describe('incident diagnostics and recovery', () => {
  test('duplicate application is rejected and no duplicate incident is created', async () => {
    const admin = as(await login('admin'));
    const ctx = await vacantListing();
    const applicant = await newProspect();
    const prospect = as(applicant.token);

    const before = await getDiagnostic(admin, 'duplicate_applications');

    const payload = {
      listingId: ctx.listingId,
      monthlyIncome: 120000,
      occupantsCount: 1,
      moveInDate: futureDate(5),
    };

    const first = await prospect.post('/api/v1/applications', payload);
    expect(first.status).toBe(201);

    const duplicate = await prospect.post('/api/v1/applications', payload);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('DUPLICATE_APPLICATION');

    const after = await getDiagnostic(admin, 'duplicate_applications');
    expect(after.count).toBe(before.count);
  });

  test('unauthorized document access is recorded by the security diagnostic', async () => {
    const admin = as(await login('admin'));
    const tenant = as(await login('tenant'));

    const document = (await query(
      "SELECT id FROM documents WHERE doc_type = 'title_deed' LIMIT 1"
    )).rows[0];

    expect(document).toBeDefined();

    const before = await getDiagnostic(admin, 'document_exposure');

    await tenant.get(`/api/v1/documents/${document.id}/download`).expect(404);

    const after = await getDiagnostic(admin, 'document_exposure');
    expect(after.count).toBeGreaterThan(before.count);
    expect(after.healthy).toBe(false);
    expect(after.repairable).toBe(false);
  });

  test('signed lease with unpaid deposit is detected and clears after recovery', async () => {
    const admin = as(await login('admin'));
    const before = await getDiagnostic(admin, 'failed_lease_workflow');

    const ctx = await vacantListing();
    const applicant = await newProspect();
    const prospect = as(applicant.token);

    const application = await prospect.post('/api/v1/applications', {
      listingId: ctx.listingId,
      monthlyIncome: 120000,
      occupantsCount: 1,
      moveInDate: futureDate(3),
      leaseMonths: 11,
    });
    expect(application.status).toBe(201);

    await ctx.owner.post(
      `/api/v1/applications/${application.body.data.id}/decision`,
      { decision: 'approved' }
    ).expect(200);

    const createdLease = await ctx.owner.post('/api/v1/leases', {
      applicationId: application.body.data.id,
    });
    expect(createdLease.status).toBe(201);

    const leaseId = createdLease.body.data.id;

    await ctx.owner.post(`/api/v1/leases/${leaseId}/send-for-signature`).expect(200);
    await prospect.post(`/api/v1/leases/${leaseId}/sign`).expect(200);

    const pending = await getDiagnostic(admin, 'failed_lease_workflow');
    expect(pending.count).toBeGreaterThan(before.count);

    const deposit = (await query(
      'SELECT * FROM deposits WHERE lease_id = $1',
      [leaseId]
    )).rows[0];

    expect(deposit).toBeDefined();

    const payment = await request(app)
      .post('/api/v1/payments/deposit')
      .set('Authorization', `Bearer ${applicant.token}`)
      .set('Idempotency-Key', `incident-deposit-${uid()}`)
      .send({
        depositId: deposit.id,
        amount: deposit.amount,
        method: 'upi',
      });

    expect(payment.status).toBe(201);

    await ctx.owner.post(`/api/v1/leases/${leaseId}/activate`).expect(200);

    const recovered = await getDiagnostic(admin, 'failed_lease_workflow');
    expect(recovered.count).toBe(before.count);
  });

  test('incident diagnostics are restricted to administrators', async () => {
    const tenant = as(await login('tenant'));
    await tenant.get(diagnosticsUrl).expect(403);
  });
});
