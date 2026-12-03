const { login, as, query } = require('./helpers');

describe('resource-level authorization', () => {
  let owner; let owner2; let tenant; let tenant2; let broker; let prospect;
  beforeAll(async () => {
    [owner, owner2, tenant, tenant2, broker, prospect] = (await Promise.all(['owner', 'owner2', 'tenant', 'tenant2', 'broker', 'prospect'].map(login))).map(as);
  });

  const propOf = async (email) => (await query(`SELECT p.id FROM properties p JOIN users u ON u.id = p.owner_id WHERE u.email = $1 LIMIT 1`, [email])).rows[0].id;

  test("owners only see their own properties and cannot edit others'", async () => {
    const foreign = await propOf('owner2@propertysphere.dev');
    const list = await owner.get('/api/v1/properties?limit=100');
    expect(list.body.data.every((p) => p.owner_name === 'Priya Sharma')).toBe(true);
    await owner.get(`/api/v1/properties/${foreign}`).expect(404);
    await owner.patch(`/api/v1/properties/${foreign}`, { name: 'Hijacked' }).expect(403);
    await owner.delete(`/api/v1/properties/${foreign}`).expect(403);
    await owner2.get(`/api/v1/properties/${foreign}`).expect(200);
  });

  test('brokers cannot change financial fields; prospects cannot create properties', async () => {
    const pid = await propOf('owner@propertysphere.dev');
    const r = await broker.patch(`/api/v1/properties/${pid}`, { purchasePrice: 1 });
    expect(r.status).toBe(403);
    await prospect.post('/api/v1/properties', { name: 'Nope', propertyType: 'house', address: 'x st', city: 'Pune', state: 'MH' }).expect(403);
  });

  test("tenants cannot read another tenant's lease", async () => {
    const lease = (await query(`SELECT l.id FROM leases l JOIN users u ON u.id = l.tenant_id WHERE u.email = 'tenant@propertysphere.dev' AND l.status = 'active'`)).rows[0].id;
    await tenant.get(`/api/v1/leases/${lease}`).expect(200);
    const r = await tenant2.get(`/api/v1/leases/${lease}`);
    expect(r.status).toBe(403);
    const mine = await tenant2.get('/api/v1/leases');
    expect(mine.body.data.every((l) => l.tenant_email === 'tenant2@propertysphere.dev')).toBe(true);
  });

  test('private documents are protected; lease documents are visible to lease parties only', async () => {
    const deed = (await query(`SELECT id FROM documents WHERE doc_type = 'title_deed' LIMIT 1`)).rows[0].id;
    const contract = (await query(`SELECT id FROM documents WHERE file_name = 'Lease-Agreement-A101.pdf'`)).rows[0].id;
    const idProof = (await query(`SELECT id FROM documents WHERE doc_type = 'id_proof' LIMIT 1`)).rows[0].id;

    const ok = await owner.get(`/api/v1/documents/${deed}/download`);
    expect(ok.status).toBe(200);
    expect(ok.headers['content-type']).toBe('application/pdf');
    await tenant.get(`/api/v1/documents/${deed}/download`).expect(404); // private, existence not revealed
    await tenant.get(`/api/v1/documents/${contract}/download`).expect(200);
    await tenant2.get(`/api/v1/documents/${contract}/download`).expect(404);
    await owner2.get(`/api/v1/documents/${contract}/download`).expect(404);
    await tenant.get(`/api/v1/documents/${idProof}/download`).expect(200); // own upload
    await broker.get(`/api/v1/documents/${idProof}/download`).expect(200); // manages the property

    const denied = await query(`SELECT count(*)::int n FROM audit_logs WHERE action = 'document.access_denied'`);
    expect(denied.rows[0].n).toBeGreaterThanOrEqual(3);
  });

  test('document upload validates type and content', async () => {
    const pid = await propOf('owner@propertysphere.dev');
    const { app, request } = require('./helpers');
    const token = await login('owner');
    const bad = await request(app).post('/api/v1/documents').set('Authorization', `Bearer ${token}`)
      .field('propertyId', pid).field('docType', 'other').attach('file', Buffer.from('MZ fake exe'), { filename: 'evil.pdf', contentType: 'application/pdf' });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('FILE_MISMATCH');
    const good = await request(app).post('/api/v1/documents').set('Authorization', `Bearer ${token}`)
      .field('propertyId', pid).field('docType', 'other').attach('file', Buffer.from('%PDF-1.4 test'), { filename: 'ok.pdf', contentType: 'application/pdf' });
    expect(good.status).toBe(201);
    expect(good.body.data).not.toHaveProperty('storage_key');
    const t = await login('tenant2');
    await request(app).post('/api/v1/documents').set('Authorization', `Bearer ${t}`)
      .field('propertyId', pid).field('docType', 'other').attach('file', Buffer.from('hello'), { filename: 'x.txt', contentType: 'text/plain' }).expect(403);
  });

  test('facility managers cannot approve applications or create leases', async () => {
    const fm = as(await login('fm'));
    const app1 = (await query(`SELECT id FROM applications WHERE status = 'submitted' LIMIT 1`)).rows[0].id;
    await fm.post(`/api/v1/applications/${app1}/decision`, { decision: 'approved' }).expect(403);
    await fm.post('/api/v1/leases', { applicationId: app1 }).expect(403);
  });
});
