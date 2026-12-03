const { login, as, newProspect, query } = require('./helpers');

describe('maintenance workflow', () => {
  let tenant; let fm; let fm2; let owner; let fmId; let reqId;
  beforeAll(async () => {
    [tenant, fm, fm2, owner] = (await Promise.all(['tenant', 'fm', 'fm2', 'owner'].map(login))).map(as);
    fmId = (await query(`SELECT id FROM users WHERE email = 'fm@propertysphere.dev'`)).rows[0].id;
  });

  test('tenant raises a request on their leased unit; non-tenants cannot', async () => {
    const r = await tenant.post('/api/v1/maintenance', { title: 'Door lock jammed', description: 'Main door lock gets stuck when turning the key.', category: 'general', priority: 'high' });
    expect(r.status).toBe(201);
    expect(r.body.data.status).toBe('open');
    expect(r.body.data.lease_id).toBeTruthy();
    reqId = r.body.data.id;
    const p = await newProspect();
    await as(p.token).post('/api/v1/maintenance', { title: 'Fake request', description: 'I do not live here at all.' }).expect(403);
    const v = await tenant.post('/api/v1/maintenance', { title: 'x', description: 'short' });
    expect(v.status).toBe(422);
  });

  test('only facility managers/admin assign; assignee must be a facility manager', async () => {
    await tenant.post(`/api/v1/maintenance/${reqId}/assign`, { assigneeId: fmId }).expect(403);
    const tenantId = (await query(`SELECT id FROM users WHERE email = 'tenant2@propertysphere.dev'`)).rows[0].id;
    const bad = await fm.post(`/api/v1/maintenance/${reqId}/assign`, { assigneeId: tenantId });
    expect(bad.body.error.code).toBe('INVALID_ASSIGNEE');
    const ok = await fm.post(`/api/v1/maintenance/${reqId}/assign`, { assigneeId: fmId, estimatedCost: 1200 });
    expect(ok.body.data).toMatchObject({ status: 'assigned', assigned_to: fmId, estimated_cost: 1200 });
  });

  test('status transitions follow the state machine', async () => {
    const skip = await fm.post(`/api/v1/maintenance/${reqId}/status`, { status: 'closed' });
    expect(skip.status).toBe(409);
    expect(skip.body.error.details.allowed).toEqual(['in_progress', 'on_hold', 'cancelled']);
    await tenant.post(`/api/v1/maintenance/${reqId}/status`, { status: 'in_progress' }).expect(403);
    await fm2.post(`/api/v1/maintenance/${reqId}/status`, { status: 'in_progress' }).expect(403); // not the assignee
    await fm.post(`/api/v1/maintenance/${reqId}/status`, { status: 'in_progress', note: 'Technician on site' }).expect(200);
    const noCost = await fm.post(`/api/v1/maintenance/${reqId}/status`, { status: 'resolved' });
    expect(noCost.body.error.code).toBe('COST_REQUIRED');
    const res = await fm.post(`/api/v1/maintenance/${reqId}/status`, { status: 'resolved', actualCost: 950 });
    expect(res.body.data).toMatchObject({ status: 'resolved', actual_cost: 950 });
    expect(res.body.data.resolved_at).toBeTruthy();
    // Requester confirms and closes
    const closed = await tenant.post(`/api/v1/maintenance/${reqId}/status`, { status: 'closed', note: 'Works now' });
    expect(closed.body.data.status).toBe('closed');
    await fm.post(`/api/v1/maintenance/${reqId}/status`, { status: 'in_progress' }).expect(409);
  });

  test('history is recorded and visibility is scoped', async () => {
    const d = await tenant.get(`/api/v1/maintenance/${reqId}`);
    expect(d.body.data.updates.map((u) => u.to_status)).toEqual(['open', 'assigned', 'in_progress', 'resolved', 'closed']);
    const t2 = as(await login('tenant2'));
    await t2.get(`/api/v1/maintenance/${reqId}`).expect(403);
    const list = await t2.get('/api/v1/maintenance');
    expect(list.body.data.every((m) => m.requested_by_name === 'Sneha Iyer')).toBe(true);
    const own = await owner.get('/api/v1/maintenance?limit=100');
    expect(own.body.data.length).toBeGreaterThan(0);
  });

  test('requester can cancel only while open', async () => {
    const r = await tenant.post('/api/v1/maintenance', { title: 'Paint touch-up', description: 'Small scratch on the bedroom wall near the door.', priority: 'low' });
    await tenant.post(`/api/v1/maintenance/${r.body.data.id}/status`, { status: 'cancelled' }).expect(200);
    const again = await tenant.post(`/api/v1/maintenance/${r.body.data.id}/status`, { status: 'cancelled' });
    expect(again.status).toBe(409);
  });
});
