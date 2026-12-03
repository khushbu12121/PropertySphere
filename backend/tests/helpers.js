const request = require('supertest');
const crypto = require('crypto');
const { createApp } = require('../src/app');
const { query, pool } = require('../src/lib/db');

const app = createApp();
const tokens = {};

async function login(user) {
  if (tokens[user]) return tokens[user];
  const res = await request(app).post('/api/v1/auth/login').send({ email: `${user}@propertysphere.dev`, password: 'Password@123' });
  if (res.status !== 200) throw new Error(`login failed for ${user}: ${JSON.stringify(res.body)}`);
  tokens[user] = res.body.data.accessToken;
  return tokens[user];
}

const as = (token) => ({
  get: (url) => request(app).get(url).set('Authorization', `Bearer ${token}`),
  post: (url, body) => request(app).post(url).set('Authorization', `Bearer ${token}`).send(body),
  patch: (url, body) => request(app).patch(url).set('Authorization', `Bearer ${token}`).send(body),
  delete: (url) => request(app).delete(url).set('Authorization', `Bearer ${token}`),
});

const uid = () => crypto.randomBytes(4).toString('hex');

async function newProspect() {
  const email = `p_${uid()}@test.dev`;
  const res = await request(app).post('/api/v1/auth/register').send({ email, password: 'Secret123', fullName: 'Test Prospect' });
  return { token: res.body.data.accessToken, id: res.body.data.user.id, email };
}

// Owner creates a property, a vacant unit and a published listing.
async function vacantListing(ownerUser = 'owner', unit = {}) {
  const owner = as(await login(ownerUser));
  const p = await owner.post('/api/v1/properties', { name: `Test Tower ${uid()}`, propertyType: 'apartment', address: '1 Test Street', city: 'Pune', state: 'Maharashtra', purchasePrice: 10000000 });
  const u = await owner.post(`/api/v1/properties/${p.body.data.id}/units`, { unitNumber: `U-${uid()}`, bedrooms: 2, bathrooms: 2, areaSqft: 900, monthlyRent: 30000, securityDeposit: 60000, ...unit });
  const l = await owner.post('/api/v1/listings', { unitId: u.body.data.id, title: 'Test listing for workflow', askingRent: u.body.data.monthly_rent, publish: true });
  return { propertyId: p.body.data.id, unitId: u.body.data.id, listingId: l.body.data.id, owner };
}

const futureDate = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

// Runs the whole happy path up to an active lease and returns ids.
async function activeLease({ startInDays = 1, months = 11 } = {}) {
  const ctx = await vacantListing();
  const pr = await newProspect();
  const prospect = as(pr.token);
  const app1 = await prospect.post('/api/v1/applications', { listingId: ctx.listingId, monthlyIncome: 120000, occupantsCount: 1, moveInDate: futureDate(startInDays), leaseMonths: months });
  await ctx.owner.post(`/api/v1/applications/${app1.body.data.id}/decision`, { decision: 'approved' });
  const lease = await ctx.owner.post('/api/v1/leases', { applicationId: app1.body.data.id });
  await ctx.owner.post(`/api/v1/leases/${lease.body.data.id}/send-for-signature`);
  await prospect.post(`/api/v1/leases/${lease.body.data.id}/sign`);
  const dep = (await query('SELECT * FROM deposits WHERE lease_id = $1', [lease.body.data.id])).rows[0];
  await request(app).post('/api/v1/payments/deposit').set('Authorization', `Bearer ${pr.token}`).set('Idempotency-Key', `dep-${uid()}-key`).send({ depositId: dep.id, amount: dep.amount, method: 'upi' });
  const act = await ctx.owner.post(`/api/v1/leases/${lease.body.data.id}/activate`);
  if (act.status !== 200) throw new Error(`activation failed ${JSON.stringify(act.body)}`);
  return { ...ctx, prospect, prospectId: pr.id, prospectToken: pr.token, applicationId: app1.body.data.id, leaseId: lease.body.data.id, depositId: dep.id };
}

afterAll(() => pool.end());

module.exports = { app, request, login, as, uid, newProspect, vacantListing, activeLease, futureDate, query, pool };
