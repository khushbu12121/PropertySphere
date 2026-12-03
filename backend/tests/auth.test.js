const { app, request, login, as, uid } = require('./helpers');

describe('authentication', () => {
  test('register → login → me → refresh rotation → logout', async () => {
    const email = `new_${uid()}@test.dev`;
    const reg = await request(app).post('/api/v1/auth/register').send({ email, password: 'Secret123', fullName: 'New User' });
    expect(reg.status).toBe(201);
    expect(reg.body.data.user.role).toBe('prospect');
    expect(reg.body.data.user).not.toHaveProperty('password_hash');

    const lg = await request(app).post('/api/v1/auth/login').send({ email: email.toUpperCase(), password: 'Secret123' });
    expect(lg.status).toBe(200);
    const me = await as(lg.body.data.accessToken).get('/api/v1/auth/me');
    expect(me.body.data.email).toBe(email);

    const r1 = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: lg.body.data.refreshToken });
    expect(r1.status).toBe(200);
    // Old refresh token is revoked after rotation (replay detection)
    const replay = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: lg.body.data.refreshToken });
    expect(replay.status).toBe(401);

    await request(app).post('/api/v1/auth/logout').send({ refreshToken: r1.body.data.refreshToken }).expect(200);
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: r1.body.data.refreshToken }).expect(401);
  });

  test('cannot self-register as admin or with weak password', async () => {
    const r = await request(app).post('/api/v1/auth/register').send({ email: `x_${uid()}@t.dev`, password: 'Secret123', fullName: 'Hacker', role: 'admin' });
    expect(r.status).toBe(422);
    const w = await request(app).post('/api/v1/auth/register').send({ email: `x_${uid()}@t.dev`, password: 'short', fullName: 'Weak' });
    expect(w.status).toBe(422);
    expect(w.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('duplicate email returns 409', async () => {
    const r = await request(app).post('/api/v1/auth/register').send({ email: 'Owner@PropertySphere.dev', password: 'Secret123', fullName: 'Dup' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('EMAIL_TAKEN');
  });

  test('wrong password and unknown email give the same safe error', async () => {
    const a = await request(app).post('/api/v1/auth/login').send({ email: 'owner@propertysphere.dev', password: 'nope' });
    const b = await request(app).post('/api/v1/auth/login').send({ email: 'ghost@propertysphere.dev', password: 'nope' });
    expect(a.status).toBe(401);
    expect(b.body.error.message).toBe(a.body.error.message);
  });

  test('protected routes require a valid token', async () => {
    await request(app).get('/api/v1/leases').expect(401);
    const r = await request(app).get('/api/v1/leases').set('Authorization', 'Bearer garbage');
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });
    expect(r.body.requestId).toBeDefined();
  });

  test('role-based access: only admins manage users', async () => {
    await as(await login('owner')).get('/api/v1/users').expect(403);
    const res = await as(await login('admin')).get('/api/v1/users?role=tenant&limit=5');
    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ page: 1, limit: 5 });
  });

  test('deactivated users are locked out immediately', async () => {
    const admin = as(await login('admin'));
    const email = `staff_${uid()}@test.dev`;
    const created = await admin.post('/api/v1/users', { email, fullName: 'Temp FM', role: 'facility_manager', password: 'Secret123' });
    const lg = await request(app).post('/api/v1/auth/login').send({ email, password: 'Secret123' });
    await admin.patch(`/api/v1/users/${created.body.data.id}`, { isActive: false }).expect(200);
    await as(lg.body.data.accessToken).get('/api/v1/maintenance').expect(401);
    await request(app).post('/api/v1/auth/login').send({ email, password: 'Secret123' }).expect(403);
  });
});
