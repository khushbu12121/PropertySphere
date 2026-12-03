// Pure rent calculation helpers (unit-tested). All money is rounded to 2 decimals.
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fmt = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const daysBetweenInclusive = (a, b) => Math.round((b - a) / 86400000) + 1;

// Same day-of-month N months later, clamped to month end (Jan 31 + 1 month = Feb 28/29).
function addMonths(d, n) {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, last)));
}

/**
 * Builds monthly rent periods for a lease.
 * Assumptions: rent is due on the first day of each period; each full period costs monthlyRent;
 * a final partial period is prorated by (days in partial period / days in the full period it belongs to).
 */
function buildRentSchedule(startDate, endDate, monthlyRent) {
  if (!(monthlyRent > 0)) throw new Error('monthlyRent must be positive');
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  if (end <= start) throw new Error('endDate must be after startDate');
  const periods = [];
  for (let i = 0; ; i++) {
    const pStart = addMonths(start, i);
    if (pStart > end) break;
    const nextStart = addMonths(start, i + 1);
    const fullEnd = addDays(nextStart, -1);
    const pEnd = fullEnd <= end ? fullEnd : end;
    const fullDays = daysBetweenInclusive(pStart, fullEnd);
    const days = daysBetweenInclusive(pStart, pEnd);
    const amount = days === fullDays ? monthlyRent : round2((monthlyRent * days) / fullDays);
    periods.push({ period_start: fmt(pStart), period_end: fmt(pEnd), due_date: fmt(pStart), amount_due: round2(amount) });
    if (i > 600) break;
  }
  return periods;
}

const outstanding = (s) => round2(Number(s.amount_due) + Number(s.late_fee || 0) - Number(s.amount_paid || 0));

// Late fee is a one-time percentage of the rent amount, applied once a period is past due + grace days.
const lateFee = (amountDue, percent) => round2((Number(amountDue) * percent) / 100);

// Status after a payment is applied (never "paid" unless the full outstanding incl. late fee is covered).
function statusAfterPayment(s, today) {
  const owed = outstanding(s);
  if (owed <= 0) return 'paid';
  if (s.due_date < today && s.status === 'overdue') return 'overdue';
  return Number(s.amount_paid) > 0 ? 'partially_paid' : s.status;
}

function isOverdue(s, today, graceDays) {
  if (['paid', 'waived'].includes(s.status)) return false;
  const cutoff = fmt(addDays(parseDate(s.due_date), graceDays));
  return today > cutoff && outstanding(s) > 0;
}

function depositSettlement(amountPaid, deductions) {
  if (deductions < 0) throw new Error('deductions cannot be negative');
  if (deductions > amountPaid) throw new Error('deductions cannot exceed the deposit held');
  const refund = round2(amountPaid - deductions);
  const status = deductions === 0 ? 'refunded' : refund === 0 ? 'forfeited' : 'partially_refunded';
  return { refunded_amount: refund, deductions: round2(deductions), status };
}

const today = () => new Date().toISOString().slice(0, 10);

module.exports = { round2, buildRentSchedule, outstanding, lateFee, statusAfterPayment, isOverdue, depositSettlement, addMonths, parseDate, fmt, addDays, today };
