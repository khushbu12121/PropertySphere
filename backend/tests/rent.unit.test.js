const rent = require('../src/lib/rent');

describe('rent calculations', () => {
  test('full 12-month lease produces 12 equal instalments', () => {
    const s = rent.buildRentSchedule('2026-01-01', '2026-12-31', 30000);
    expect(s).toHaveLength(12);
    expect(s.every((x) => x.amount_due === 30000)).toBe(true);
    expect(s[0]).toEqual({ period_start: '2026-01-01', period_end: '2026-01-31', due_date: '2026-01-01', amount_due: 30000 });
    expect(s[11].period_end).toBe('2026-12-31');
  });

  test('final partial period is prorated by days', () => {
    const s = rent.buildRentSchedule('2026-01-15', '2026-03-31', 31000);
    expect(s.map((x) => x.period_start)).toEqual(['2026-01-15', '2026-02-15', '2026-03-15']);
    // Mar 15 → Mar 31 is 17 of the 31 days in the Mar 15 → Apr 14 period
    expect(s[2].amount_due).toBe(17000);
    expect(s[2].period_end).toBe('2026-03-31');
  });

  test('month-end start dates clamp correctly (Jan 31 → Feb 28)', () => {
    const s = rent.buildRentSchedule('2026-01-31', '2026-04-29', 10000);
    expect(s[1].period_start).toBe('2026-02-28');
  });

  test('sum of instalments equals rent × months for whole-month leases', () => {
    const s = rent.buildRentSchedule('2026-04-01', '2027-02-28', 38000);
    expect(s.reduce((a, x) => a + x.amount_due, 0)).toBe(38000 * 11);
  });

  test('invalid inputs are rejected', () => {
    expect(() => rent.buildRentSchedule('2026-01-01', '2025-12-31', 100)).toThrow();
    expect(() => rent.buildRentSchedule('2026-01-01', '2026-12-31', 0)).toThrow();
  });

  test('outstanding includes late fee and late fee is a percentage', () => {
    expect(rent.outstanding({ amount_due: 10000, late_fee: 500, amount_paid: 2500 })).toBe(8000);
    expect(rent.lateFee(38000, 5)).toBe(1900);
  });

  test('status after payment', () => {
    expect(rent.statusAfterPayment({ amount_due: 100, late_fee: 0, amount_paid: 100, status: 'pending', due_date: '2026-01-01' }, '2026-01-02')).toBe('paid');
    expect(rent.statusAfterPayment({ amount_due: 100, late_fee: 0, amount_paid: 40, status: 'pending', due_date: '2026-01-01' }, '2026-01-02')).toBe('partially_paid');
    expect(rent.statusAfterPayment({ amount_due: 100, late_fee: 5, amount_paid: 100, status: 'overdue', due_date: '2026-01-01' }, '2026-02-01')).toBe('overdue');
  });

  test('overdue only after grace period', () => {
    const s = { due_date: '2026-03-01', amount_due: 100, late_fee: 0, amount_paid: 0, status: 'pending' };
    expect(rent.isOverdue(s, '2026-03-06', 5)).toBe(false);
    expect(rent.isOverdue(s, '2026-03-07', 5)).toBe(true);
    expect(rent.isOverdue({ ...s, status: 'paid' }, '2026-04-01', 5)).toBe(false);
  });

  test('deposit settlement outcomes', () => {
    expect(rent.depositSettlement(60000, 0)).toEqual({ refunded_amount: 60000, deductions: 0, status: 'refunded' });
    expect(rent.depositSettlement(60000, 12500)).toEqual({ refunded_amount: 47500, deductions: 12500, status: 'partially_refunded' });
    expect(rent.depositSettlement(60000, 60000).status).toBe('forfeited');
    expect(() => rent.depositSettlement(60000, 60001)).toThrow(/exceed/);
    expect(() => rent.depositSettlement(60000, -1)).toThrow();
  });
});
