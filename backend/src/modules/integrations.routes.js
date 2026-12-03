// Inbound webhooks from the sandbox providers. Bodies are verified with HMAC-SHA256 and de-duplicated by event id.
const router = require('express').Router();
const express = require('express');
const { tx } = require('../lib/db');
const { ok, wrap } = require('../lib/http');
const { E } = require('../lib/errors');
const sig = require('../integrations/webhookSig');
const { applyEsignCompletion } = require('./lifecycle.service');
const { audit } = require('../lib/audit');
const rent = require('../lib/rent');

const raw = express.raw({ type: 'application/json', limit: '100kb' });

function verified(req) {
  const body = req.body instanceof Buffer ? req.body.toString('utf8') : '';
  if (!sig.verify(body, req.get('X-Signature'))) throw E.unauthorized('Invalid webhook signature');
  try { return JSON.parse(body); } catch { throw E.badRequest('Malformed webhook payload'); }
}

router.post('/esign/webhook', raw, wrap(async (req, res) => {
  const event = verified(req);
  if (!event.id || !event.type || !event.data) throw E.badRequest('Invalid event');
  const r = await applyEsignCompletion(event, null, req.id);
  ok(res, { received: true, duplicate: !!r.duplicate });
}));

// Supports "payment.refunded": reverses a successful payment exactly once.
router.post('/payments/webhook', raw, wrap(async (req, res) => {
  const event = verified(req);
  if (!event.id || !event.type) throw E.badRequest('Invalid event');
  const result = await tx(async (db) => {
    const ins = await db.query(`INSERT INTO webhook_events (provider, event_id, event_type, payload) VALUES ('payment-sandbox',$1,$2,$3) ON CONFLICT DO NOTHING RETURNING id`, [event.id, event.type, event]);
    if (!ins.rows[0]) return { duplicate: true };
    if (event.type !== 'payment.refunded') return { ignored: true };
    const p = (await db.query(`SELECT * FROM payments WHERE provider_ref = $1 FOR UPDATE`, [event.data && event.data.providerRef])).rows[0];
    if (!p) throw E.notFound('Payment');
    if (p.status !== 'succeeded') return { ignored: true, reason: `payment is ${p.status}` };
    await db.query(`UPDATE payments SET status = 'refunded' WHERE id = $1`, [p.id]);
    if (p.rent_schedule_id) {
      const s = (await db.query(`SELECT * FROM rent_schedules WHERE id = $1 FOR UPDATE`, [p.rent_schedule_id])).rows[0];
      const paid = rent.round2(Number(s.amount_paid) - Number(p.amount));
      const status = s.due_date < rent.today() && s.status !== 'pending' && paid < Number(s.amount_due) ? (s.late_fee > 0 ? 'overdue' : 'pending') : paid > 0 ? 'partially_paid' : 'pending';
      await db.query(`UPDATE rent_schedules SET amount_paid = $2, status = $3, updated_at = now() WHERE id = $1`, [s.id, paid, status]);
    }
    await audit(db, { action: 'payment.refunded', entityType: 'payment', entityId: p.id, details: { eventId: event.id } });
    return { refunded: p.id };
  });
  ok(res, { received: true, ...result });
}));

module.exports = router;
