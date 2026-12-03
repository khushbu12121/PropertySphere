const { app, request, login, as, uid, activeLease, query, futureDate } = require('./helpers');
const sig = require('../src/integrations/webhookSig');
const money = require('../src/modules/money.service');

const pay = (token, body, key, path = 'rent') => {
  const r = request(app).post(`/api/v1/payments/${path}`).set('Authorization', `Bearer ${token}`);
  if (key) r.set('Idempotency-Key', key);
  return r.send(body);
};

describe('rent, deposits and payments', () => {
  let L; let s1; let s2;
  beforeAll(async () => {
    L = await activeLease();
    const s = (await query('SELECT * FROM rent_schedules WHERE lease_id = $1 ORDER BY period_start', [L.leaseId])).rows;
    [s1, s2] = s;
  });

  test('Idempotency-Key header is required', async () => {
    const r = await pay(L.prospectToken, { scheduleId: s1.id, amount: 100, method: 'upi' });
    expect(r.status).toBe(400);
  });

  test('repeated requests with the same key never create a second payment', async () => {
    const key = `rent-${uid()}-abc`;
    const first = await pay(L.prospectToken, { scheduleId: s1.id, amount: 10000, method: 'upi' }, key);
    expect(first.status).toBe(201);
    expect(first.body.data.replayed).toBe(false);
    const again = await pay(L.prospectToken, { scheduleId: s1.id, amount: 10000, method: 'upi' }, key);
    expect(again.status).toBe(200);
    expect(again.body.data.replayed).toBe(true);
    expect(again.body.data.id).toBe(first.body.data.id);
    const n = (await query('SELECT count(*)::int n FROM payments WHERE rent_schedule_id = $1', [s1.id])).rows[0].n;
    expect(n).toBe(1);
    const row = (await query('SELECT amount_paid, status FROM rent_schedules WHERE id = $1', [s1.id])).rows[0];
    expect(row).toEqual({ amount_paid: 10000, status: 'partially_paid' });

    const mismatch = await pay(L.prospectToken, { scheduleId: s1.id, amount: 999, method: 'upi' }, key);
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  test('concurrent retries with one key result in exactly one payment', async () => {
    const key = `rent-${uid()}-concurrent`;
    const rs = await Promise.all([1, 2, 3, 4, 5].map(() => pay(L.prospectToken, { scheduleId: s1.id, amount: 5000, method: 'upi' }, key)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 200)).toHaveLength(4);
    const row = (await query('SELECT amount_paid FROM rent_schedules WHERE id = $1', [s1.id])).rows[0];
    expect(row.amount_paid).toBe(15000);
  });

  test('overpayment rejected, exact settlement marks paid, further payment rejected', async () => {
    const over = await pay(L.prospectToken, { scheduleId: s1.id, amount: 15001, method: 'upi' }, `k-${uid()}-over`);
    expect(over.status).toBe(422);
    expect(over.body.error.details.outstanding).toBe(15000);
    await pay(L.prospectToken, { scheduleId: s1.id, amount: 15000, method: 'card' }, `k-${uid()}-full`).expect(201);
    expect((await query('SELECT status FROM rent_schedules WHERE id = $1', [s1.id])).rows[0].status).toBe('paid');
    const more = await pay(L.prospectToken, { scheduleId: s1.id, amount: 1, method: 'upi' }, `k-${uid()}-more`);
    expect(more.body.error.code).toBe('ALREADY_PAID');
  });

  test('declined sandbox payment is recorded but does not change the balance', async () => {
    const r = await pay(L.prospectToken, { scheduleId: s2.id, amount: 100.13, method: 'card' }, `k-${uid()}-decl`);
    expect(r.status).toBe(402);
    expect(r.body.error.code).toBe('PAYMENT_DECLINED');
    expect((await query('SELECT amount_paid FROM rent_schedules WHERE id = $1', [s2.id])).rows[0].amount_paid).toBe(0);
    expect((await query(`SELECT status FROM payments WHERE id = $1`, [r.body.error.details.paymentId])).rows[0].status).toBe('failed');
  });

  test('other users cannot pay; managers may record offline payments only', async () => {
    const t2 = await login('tenant2');
    await pay(t2, { scheduleId: s2.id, amount: 100, method: 'upi' }, `k-${uid()}-t2`).expect(403);
    const ownerTok = await login('owner');
    await pay(ownerTok, { scheduleId: s2.id, amount: 100, method: 'card' }, `k-${uid()}-oc`).expect(403);
    await pay(ownerTok, { scheduleId: s2.id, amount: 100, method: 'cash' }, `k-${uid()}-cash`).expect(201);
  });

  test('payment amounts are validated', async () => {
    const r = await pay(L.prospectToken, { scheduleId: s2.id, amount: -5, method: 'upi' }, `k-${uid()}-neg`);
    expect(r.status).toBe(422);
    const r2 = await pay(L.prospectToken, { scheduleId: s2.id, amount: 10.555, method: 'upi' }, `k-${uid()}-dec`);
    expect(r2.status).toBe(422);
  });

  test('deposit: cannot be paid twice; settlement only after tenancy ends; deduction rules', async () => {
    const again = await pay(L.prospectToken, { depositId: L.depositId, amount: 1, method: 'upi' }, `k-${uid()}-dep`, 'deposit');
    expect(again.body.error.code).toBe('DEPOSIT_NOT_PENDING');
    const early = await L.owner.post(`/api/v1/deposits/${L.depositId}/settle`, { deductions: 0 });
    expect(early.body.error.code).toBe('TENANCY_ONGOING');
    await L.owner.post(`/api/v1/leases/${L.leaseId}/terminate`, { reason: 'Moving out', effectiveDate: futureDate(20) }).expect(200);
    const tooMuch = await L.owner.post(`/api/v1/deposits/${L.depositId}/settle`, { deductions: 60001, reason: 'x' });
    expect(tooMuch.body.error.code).toBe('INVALID_DEDUCTION');
    const noReason = await L.owner.post(`/api/v1/deposits/${L.depositId}/settle`, { deductions: 500 });
    expect(noReason.body.error.code).toBe('REASON_REQUIRED');
    const ok = await L.owner.post(`/api/v1/deposits/${L.depositId}/settle`, { deductions: 7500, reason: 'Broken window' });
    expect(ok.body.data).toMatchObject({ status: 'partially_refunded', refunded_amount: 52500, deductions: 7500 });
    const twice = await L.owner.post(`/api/v1/deposits/${L.depositId}/settle`, { deductions: 0 });
    expect(twice.status).toBe(409);
  });

  test('overdue job applies a one-time late fee after the grace period', async () => {
    const X = await activeLease();
    const s = (await query('SELECT * FROM rent_schedules WHERE lease_id = $1 ORDER BY period_start LIMIT 1', [X.leaseId])).rows[0];
    const later = new Date(new Date(s.due_date).getTime() + 10 * 86400000).toISOString().slice(0, 10);
    await money.markOverdue(later);
    let row = (await query('SELECT * FROM rent_schedules WHERE id = $1', [s.id])).rows[0];
    expect(row.status).toBe('overdue');
    expect(row.late_fee).toBe(1500);
    await money.markOverdue(later); // idempotent: fee not applied twice
    row = (await query('SELECT * FROM rent_schedules WHERE id = $1', [s.id])).rows[0];
    expect(row.late_fee).toBe(1500);
    const r = await pay(X.prospectToken, { scheduleId: s.id, amount: 31500, method: 'upi' }, `k-${uid()}-late`);
    expect(r.status).toBe(201);
    expect((await query('SELECT status FROM rent_schedules WHERE id = $1', [s.id])).rows[0].status).toBe('paid');
  });

  test('signed payment webhook: bad signature rejected, refund applied exactly once', async () => {
    const p = (await query(`SELECT * FROM payments WHERE rent_schedule_id = $1 AND status = 'succeeded' ORDER BY created_at LIMIT 1`, [s1.id])).rows[0];
    const body = JSON.stringify({ id: `evt_${uid()}`, type: 'payment.refunded', data: { providerRef: p.provider_ref } });
    await request(app).post('/api/v1/integrations/payments/webhook').set('Content-Type', 'application/json').set('X-Signature', 't=1,v1=bad').send(body).expect(401);
    const send = () => request(app).post('/api/v1/integrations/payments/webhook').set('Content-Type', 'application/json').set('X-Signature', sig.sign(body)).send(body);
    const r1 = await send();
    expect(r1.body.data.refunded).toBe(p.id);
    const r2 = await send();
    expect(r2.body.data.duplicate).toBe(true);
    const row = (await query('SELECT amount_paid FROM rent_schedules WHERE id = $1', [s1.id])).rows[0];
    expect(row.amount_paid).toBe(30000 - Number(p.amount));
  });

  test('rent summary and schedules are scoped to the user', async () => {
    const t = as(await login('tenant'));
    const r = await t.get('/api/v1/rent-schedules?limit=50');
    expect(r.body.data.every((x) => x.tenant_name === 'Karan Malhotra')).toBe(true);
    const sum = await t.get('/api/v1/rent/summary');
    expect(Number(sum.body.data.arrears)).toBeGreaterThan(0);
  });
});
