const { app, request, login, as, vacantListing, query } = require('./helpers');

describe('listings, search and platform behaviour', () => {
  test('public search returns only published listings on vacant units, with filters and pagination', async () => {
    const r = await request(app).get('/api/v1/listings?limit=50');
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(0);
    expect(r.body.data.every((l) => l.status === 'published' && l.unit_status === 'vacant')).toBe(true);
    expect(r.body.meta).toMatchObject({ page: 1, limit: 50 });

    const f = await request(app).get('/api/v1/listings?city=Mumbai&bedrooms=2&maxRent=200000&sort=rent_asc');
    expect(f.body.data.every((l) => l.city === 'Mumbai' && l.bedrooms >= 2 && l.asking_rent <= 200000)).toBe(true);
    const rents = f.body.data.map((l) => l.asking_rent);
    expect(rents).toEqual([...rents].sort((a, b) => a - b));

    const p2 = await request(app).get('/api/v1/listings?limit=2&page=2');
    expect(p2.body.meta.page).toBe(2);
    expect(p2.body.data.length).toBeLessThanOrEqual(2);
  });

  test('invalid search input is rejected with a validation error', async () => {
    const r = await request(app).get('/api/v1/listings?minRent=-4&type=castle');
    expect(r.status).toBe(422);
    expect(r.body.error.details.length).toBeGreaterThanOrEqual(2);
  });

  test('listing status machine and availability guard', async () => {
    const ctx = await vacantListing();
    await ctx.owner.post(`/api/v1/listings/${ctx.listingId}/status`, { status: 'paused' }).expect(200);
    await ctx.owner.post(`/api/v1/listings/${ctx.listingId}/status`, { status: 'archived' }).expect(200);
    const bad = await ctx.owner.post(`/api/v1/listings/${ctx.listingId}/status`, { status: 'published' });
    expect(bad.body.error.code).toBe('INVALID_TRANSITION');
    // Occupied units cannot be published as available
    const occ = (await query(`SELECT u.id FROM units u JOIN properties p ON p.id = u.property_id JOIN users o ON o.id = p.owner_id WHERE u.status = 'occupied' AND o.email = 'owner@propertysphere.dev' LIMIT 1`)).rows[0].id;
    const pub = await ctx.owner.post('/api/v1/listings', { unitId: occ, title: 'Trying to list an occupied unit', askingRent: 1000, publish: true });
    expect(pub.body.error.code).toBe('UNIT_NOT_AVAILABLE');
    const hist = await ctx.owner.get(`/api/v1/listings/${ctx.listingId}/history`);
    expect(hist.body.data.map((h) => h.to_status)).toEqual(['archived', 'paused', 'published']);
  });

  test('draft listings are hidden from the public but visible to the manager', async () => {
    const draft = (await query(`SELECT id FROM listings WHERE status = 'draft' LIMIT 1`)).rows[0].id;
    await request(app).get(`/api/v1/listings/${draft}`).expect(404);
    const owner = await login('owner');
    const r = await request(app).get(`/api/v1/listings/${draft}`).set('Authorization', `Bearer ${owner}`);
    expect(r.status).toBe(200);
    expect(r.body.data.canManage).toBe(true);
  });

  test('nearby search delegates to the geo service; outage returns a safe 503', async () => {
    const down = await request(app).get('/api/v1/listings/nearby?lat=12.97&lng=77.59&radiusKm=10');
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(JSON.stringify(down.body)).not.toMatch(/stack|at \//);

    const spy = jest.spyOn(global, 'fetch').mockImplementation(async (_url, opts) => {
      const body = JSON.parse(opts.body);
      return { ok: true, status: 200, json: async () => ({ results: body.items.map((i) => ({ id: i.id, distance_km: 1.5 })), summary: { count: body.items.length } }) };
    });
    const ok = await request(app).get('/api/v1/listings/nearby?lat=12.97&lng=77.59&radiusKm=10');
    expect(ok.status).toBe(200);
    expect(ok.body.data.every((l) => l.city === 'Bengaluru' && l.distance_km === 1.5)).toBe(true);
    const sent = JSON.parse(spy.mock.calls[0][1].body);
    expect(sent.items.every((i) => Math.abs(i.lat - 12.97) < 0.1)).toBe(true); // SQL bounding box pre-filter
    spy.mockRestore();
    await request(app).get('/api/v1/listings/nearby?lat=200&lng=77').expect(422);
  });

  test('inquiries and site visits', async () => {
    const ctx = await vacantListing();
    const pr = as(await login('prospect2'));
    const inq = await pr.post('/api/v1/inquiries', { listingId: ctx.listingId, message: 'Is parking included?' });
    expect(inq.status).toBe(201);
    await ctx.owner.post(`/api/v1/inquiries/${inq.body.data.id}/respond`, { response: 'Yes, one covered slot.' }).expect(200);
    const slot = new Date(Date.now() + 3 * 86400000); slot.setUTCHours(6, 0, 0, 0); // 11:30 IST
    const v = await pr.post('/api/v1/visits', { listingId: ctx.listingId, scheduledAt: slot.toISOString() });
    expect(v.status).toBe(201);
    const clash = await as(await login('prospect3')).post('/api/v1/visits', { listingId: ctx.listingId, scheduledAt: slot.toISOString() });
    expect(clash.body.error.code).toBe('SLOT_TAKEN');
    const night = new Date(slot); night.setUTCHours(18, 0, 0, 0);
    expect((await pr.post('/api/v1/visits', { listingId: ctx.listingId, scheduledAt: night.toISOString() })).body.error.code).toBe('INVALID_SLOT');
    await pr.post(`/api/v1/visits/${v.body.data.id}/status`, { status: 'confirmed' }).expect(403);
    await ctx.owner.post(`/api/v1/visits/${v.body.data.id}/status`, { status: 'confirmed' }).expect(200);
    await ctx.owner.post(`/api/v1/visits/${v.body.data.id}/status`, { status: 'completed' }).expect(200);
    await ctx.owner.post(`/api/v1/visits/${v.body.data.id}/status`, { status: 'cancelled' }).expect(409);
  });

  test('health, readiness, request ids and safe errors', async () => {
    await request(app).get('/health').expect(200);
    const ready = await request(app).get('/ready');
    expect(ready.body.database).toBe('up');
    const nf = await request(app).get('/api/v1/nope').set('x-request-id', 'test-req-123');
    expect(nf.status).toBe(401); // unknown routes behind auth are not revealed
    const r = await request(app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{bad json');
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('BAD_REQUEST');
    const id = await request(app).get('/health').set('x-request-id', 'trace-abc-123');
    expect(id.headers['x-request-id']).toBe('trace-abc-123');
    const owner = await login('owner');
    const malformed = await request(app).get('/api/v1/properties/not-a-uuid').set('Authorization', `Bearer ${owner}`);
    expect(malformed.status).toBe(400);
  });

  test('incident drill: simulate incorrect availability, detect, repair', async () => {
    const admin = as(await login('admin'));
    const sim = await admin.post('/api/v1/admin/incidents/simulate', { scenario: 'incorrect_availability' });
    expect(sim.body.data.affected).toBe(1);
    let diag = await admin.get('/api/v1/admin/incidents/diagnostics');
    expect(diag.body.data.find((d) => d.key === 'incorrect_availability').healthy).toBe(false);
    // Public search still hides it because availability requires a vacant unit
    const pub = await request(app).get('/api/v1/listings?limit=100');
    expect(pub.body.data.every((l) => l.unit_status === 'vacant')).toBe(true);
    await admin.post('/api/v1/admin/incidents/incorrect_availability/repair').expect(200);
    diag = await admin.get('/api/v1/admin/incidents/diagnostics');
    expect(diag.body.data.find((d) => d.key === 'incorrect_availability').healthy).toBe(true);

    await admin.post('/api/v1/admin/incidents/simulate', { scenario: 'rent_payment_mismatch' }).expect(200);
    diag = await admin.get('/api/v1/admin/incidents/diagnostics');
    expect(diag.body.data.find((d) => d.key === 'rent_payment_mismatch').healthy).toBe(false);
    await admin.post('/api/v1/admin/incidents/rent_payment_mismatch/repair').expect(200);
    diag = await admin.get('/api/v1/admin/incidents/diagnostics');
    expect(diag.body.data.find((d) => d.key === 'rent_payment_mismatch').healthy).toBe(true);
  });

  test('dashboard summary is role-aware', async () => {
    const o = await as(await login('owner')).get('/api/v1/dashboard/summary');
    expect(o.body.data.kpis.units).toBeGreaterThan(0);
    const t = await as(await login('tenant')).get('/api/v1/dashboard/summary');
    expect(t.body.data.activeLease.property_name).toBe('Skyline Residences');
    expect(t.body.data.kpis).toBeUndefined();
  });
});
