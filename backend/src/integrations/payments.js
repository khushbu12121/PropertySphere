// SIMULATED payment sandbox adapter. No real money moves and no card data is accepted or stored.
// Deterministic outcomes for demos/tests: method "card" with amount ending in .13 fails ("card_declined").
// A real provider (e.g. Razorpay/Stripe test mode) would replace charge() behind the same interface.
const crypto = require('crypto');

async function charge({ amount, method, idempotencyKey }) {
  await new Promise((r) => setTimeout(r, 5));
  const cents = Math.round(amount * 100) % 100;
  if (method === 'card' && cents === 13) {
    return { ok: false, providerRef: `sbx_fail_${crypto.randomBytes(6).toString('hex')}`, failureReason: 'card_declined' };
  }
  const ref = `sbx_pay_${crypto.createHash('sha1').update(idempotencyKey).digest('hex').slice(0, 14)}`;
  return { ok: true, providerRef: ref };
}

module.exports = { name: 'sandbox', charge };
