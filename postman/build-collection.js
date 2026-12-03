// Builds a Postman v2.1 collection with an auth flow (tokens saved to collection variables) and test assertions.
const fs = require('fs');
const out = process.argv[2];
const req = (name, method, path, body, opts = {}) => ({
  name,
  event: opts.tests ? [{ listen: 'test', script: { exec: opts.tests } }] : undefined,
  request: {
    method,
    auth: opts.noAuth ? { type: 'noauth' } : undefined,
    header: [{ key: 'Content-Type', value: 'application/json' }, ...(opts.headers || [])],
    url: { raw: `{{baseUrl}}${path}`, host: ['{{baseUrl}}'], path: path.split('?')[0].split('/').filter(Boolean), query: path.includes('?') ? path.split('?')[1].split('&').map((kv) => ({ key: kv.split('=')[0], value: kv.split('=')[1] })) : undefined },
    body: body ? { mode: 'raw', raw: JSON.stringify(body, null, 2) } : undefined,
    description: opts.description,
  },
});
const loginAs = (user, varName) => req(`Login as ${user}`, 'POST', '/auth/login', { email: `${user}@propertysphere.dev`, password: 'Password@123' }, {
  noAuth: true,
  tests: [`pm.test('200 OK', () => pm.response.to.have.status(200));`, `const d = pm.response.json().data; pm.collectionVariables.set('${varName}', d.accessToken); pm.collectionVariables.set('token', d.accessToken);`],
});
const ok = (code = 200) => [`pm.test('status ${code}', () => pm.response.to.have.status(${code}));`, `pm.test('envelope', () => pm.expect(pm.response.json()).to.have.property('requestId'));`];
const col = {
  info: { name: 'PropertySphere API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json', description: 'Run folders top-to-bottom against a freshly seeded database (npm run db:reset). Login requests store tokens in collection variables.' },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] },
  variable: [{ key: 'baseUrl', value: 'http://localhost:4013/api/v1' }, { key: 'token', value: '' }, { key: 'ownerToken', value: '' }, { key: 'tenantToken', value: '' }, { key: 'listingId', value: '' }, { key: 'scheduleId', value: '' }, { key: 'leaseId', value: '' }],
  item: [
    { name: '01 Auth', item: [
      loginAs('owner', 'ownerToken'),
      req('Login wrong password (401)', 'POST', '/auth/login', { email: 'owner@propertysphere.dev', password: 'nope' }, { noAuth: true, tests: [`pm.test('401', () => pm.response.to.have.status(401));`] }),
      req('Register prospect', 'POST', '/auth/register', { email: 'new.prospect.{{$timestamp}}@example.dev', password: 'Secret123', fullName: 'New Prospect' }, { noAuth: true, tests: ok(201) }),
      req('Me', 'GET', '/auth/me', null, { tests: ok() }),
    ] },
    { name: '02 Listings & geo search', item: [
      req('Search listings (public)', 'GET', '/listings?city=Bengaluru&bedrooms=1&sort=rent_asc&limit=5', null, { noAuth: true, tests: [...ok(), `const d = pm.response.json().data; if (d.length) pm.collectionVariables.set('listingId', d[0].id);`] }),
      req('Listing details', 'GET', '/listings/{{listingId}}', null, { noAuth: true, tests: ok() }),
      req('Nearby (geo service)', 'GET', '/listings/nearby?lat=12.9716&lng=77.5946&radiusKm=15', null, { noAuth: true, tests: ok() }),
      req('Validation error (422)', 'GET', '/listings?minRent=-1&type=castle', null, { noAuth: true, tests: [`pm.test('422', () => pm.response.to.have.status(422));`] }),
    ] },
    { name: '03 Properties (owner)', item: [
      loginAs('owner', 'ownerToken'),
      req('My properties', 'GET', '/properties?limit=5', null, { tests: ok() }),
      req('Create property', 'POST', '/properties', { name: 'Postman Heights', propertyType: 'apartment', address: '9 API Lane', city: 'Pune', state: 'Maharashtra', purchasePrice: 9000000 }, { tests: [...ok(201), `pm.collectionVariables.set('propertyId', pm.response.json().data.id);`] }),
      req('Add unit', 'POST', '/properties/{{propertyId}}/units', { unitNumber: 'P-101', bedrooms: 2, bathrooms: 2, areaSqft: 900, monthlyRent: 28000, securityDeposit: 84000 }, { tests: ok(201) }),
    ] },
    { name: '04 Applications & leases', item: [
      loginAs('prospect2', 'prospectToken'),
      req('Apply (duplicate → 409 on second run)', 'POST', '/applications', { listingId: '{{listingId}}', monthlyIncome: 150000, occupantsCount: 2, moveInDate: '2027-06-01', leaseMonths: 11 }),
      req('My applications', 'GET', '/applications', null, { tests: ok() }),
      loginAs('broker', 'brokerToken'),
      req('Pending applications', 'GET', '/applications?status=submitted', null, { tests: [...ok(), `const d = pm.response.json().data; if (d.length) pm.collectionVariables.set('applicationId', d[0].id);`] }),
      req('Approve application', 'POST', '/applications/{{applicationId}}/decision', { decision: 'approved', note: 'Verified' }),
      req('Create lease', 'POST', '/leases', { applicationId: '{{applicationId}}' }, { tests: [`if (pm.response.code === 201) pm.collectionVariables.set('leaseId', pm.response.json().data.id);`] }),
      req('Activate before signature (409 SIGNATURE_REQUIRED)', 'POST', '/leases/{{leaseId}}/activate'),
      req('Send for e-signature', 'POST', '/leases/{{leaseId}}/send-for-signature'),
      req('Leases', 'GET', '/leases?status=active', null, { tests: ok() }),
    ] },
    { name: '05 Rent & payments (tenant)', item: [
      loginAs('tenant', 'tenantToken'),
      req('My open instalments', 'GET', '/rent-schedules?status=overdue', null, { tests: [...ok(), `const d = pm.response.json().data; if (d.length) { pm.collectionVariables.set('scheduleId', d[0].id); pm.collectionVariables.set('outstanding', d[0].outstanding); }`] }),
      req('Pay rent (idempotent)', 'POST', '/payments/rent', { scheduleId: '{{scheduleId}}', amount: 1000, method: 'upi' }, { headers: [{ key: 'Idempotency-Key', value: 'postman-demo-key-0001' }], description: 'Send twice: the second call returns 200 with replayed=true and no new payment.' }),
      req('Pay rent again with same key (replay)', 'POST', '/payments/rent', { scheduleId: '{{scheduleId}}', amount: 1000, method: 'upi' }, { headers: [{ key: 'Idempotency-Key', value: 'postman-demo-key-0001' }], tests: [`pm.test('replayed', () => pm.expect(pm.response.json().data.replayed).to.eql(true));`] }),
      req('Payment history', 'GET', '/payments', null, { tests: ok() }),
      req('Rent summary', 'GET', '/rent/summary', null, { tests: ok() }),
    ] },
    { name: '06 Maintenance', item: [
      loginAs('tenant', 'tenantToken'),
      req('Create request', 'POST', '/maintenance', { title: 'Bathroom exhaust fan noisy', description: 'Exhaust fan makes a grinding noise when switched on.', category: 'electrical', priority: 'medium' }, { tests: [...ok(201), `pm.collectionVariables.set('maintenanceId', pm.response.json().data.id);`] }),
      loginAs('fm', 'fmToken'),
      req('Board', 'GET', '/maintenance?status=open', null, { tests: ok() }),
      req('Invalid transition (409)', 'POST', '/maintenance/{{maintenanceId}}/status', { status: 'closed' }, { tests: [`pm.test('409', () => pm.response.to.have.status(409));`] }),
    ] },
    { name: '07 Analytics & admin', item: [
      loginAs('owner', 'ownerToken'),
      req('Portfolio analytics', 'GET', '/analytics/portfolio', null, { tests: ok() }),
      req('Dashboard', 'GET', '/dashboard/summary', null, { tests: ok() }),
      loginAs('admin', 'adminToken'),
      req('Incident diagnostics', 'GET', '/admin/incidents/diagnostics', null, { tests: ok() }),
      req('Integrations status', 'GET', '/admin/integrations', null, { tests: ok() }),
      req('Audit log', 'GET', '/admin/audit-logs?limit=10', null, { tests: ok() }),
    ] },
    { name: '08 Authorization checks', item: [
      loginAs('tenant2', 'tenant2Token'),
      req('Tenant2 cannot list users (403)', 'GET', '/users', null, { tests: [`pm.test('403', () => pm.response.to.have.status(403));`] }),
      req('No token (401)', 'GET', '/leases', null, { noAuth: true, tests: [`pm.test('401', () => pm.response.to.have.status(401));`] }),
    ] },
  ],
};
fs.writeFileSync(out, JSON.stringify(col, null, 2));
console.log('wrote', out);
