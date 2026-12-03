// Inquiries and site visits (the top of the rental funnel).
const router = require('express').Router();
const { z } = require('zod');
const { query, tx } = require('../lib/db');
const { ok, wrap, parse, pageParams, pageMeta, where } = require('../lib/http');
const { E } = require('../lib/errors');
const { requireRole } = require('../lib/auth');
const { canManageProperty } = require('../lib/access');
const { audit } = require('../lib/audit');
const { notify } = require('../lib/notify');
const { loadListing } = require('./listings.routes');

function leadScope(user, w, alias) {
  if (user.role === 'admin') return;
  if (user.role === 'owner') return w.add('p.owner_id = ?', user.id);
  if (user.role === 'broker') return w.add('p.broker_id = ?', user.id);
  if (['prospect', 'tenant'].includes(user.role)) return w.add(`${alias}.prospect_id = ?`, user.id);
  w.add('FALSE');
}

// ── Inquiries ──
router.post('/inquiries', requireRole('prospect', 'tenant'), wrap(async (req, res) => {
  const b = parse(z.object({ listingId: z.string().uuid(), message: z.string().trim().min(5).max(2000) }), req.body);
  const inq = await tx(async (db) => {
    const l = await loadListing(db, b.listingId);
    if (l.status !== 'published') throw E.conflict('LISTING_NOT_PUBLISHED', 'This listing is not accepting inquiries');
    const { rows } = await db.query(`INSERT INTO inquiries (listing_id, prospect_id, message) VALUES ($1,$2,$3) RETURNING *`, [l.id, req.user.id, b.message]);
    await notify(db, l.broker_id || l.owner_id, { type: 'inquiry.new', title: 'New property inquiry', body: `${req.user.full_name}: ${b.message.slice(0, 120)}`, link: '/inquiries', email: true });
    return rows[0];
  });
  ok(res, inq, 201);
}));

router.get('/inquiries', wrap(async (req, res) => {
  const p = pageParams(req.query);
  const w = where();
  leadScope(req.user, w, 'i');
  if (req.query.status) w.add('i.status = ?', req.query.status);
  const from = `FROM inquiries i JOIN listings l ON l.id = i.listing_id JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id JOIN users pr ON pr.id = i.prospect_id`;
  const total = (await query(`SELECT count(*)::int n ${from} ${w.sql}`, w.params)).rows[0].n;
  const { rows } = await query(
    `SELECT i.*, l.title AS listing_title, p.name AS property_name, p.city, pr.full_name AS prospect_name, pr.email AS prospect_email
     ${from} ${w.sql} ORDER BY i.created_at DESC LIMIT ${p.limit} OFFSET ${p.offset}`, w.params);
  ok(res, rows, 200, pageMeta(p, total));
}));

async function loadInquiry(db, id) {
  const { rows } = await db.query(
    `SELECT i.*, p.owner_id, p.broker_id FROM inquiries i JOIN listings l ON l.id = i.listing_id JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id WHERE i.id = $1`, [id]);
  if (!rows[0]) throw E.notFound('Inquiry');
  return rows[0];
}

router.post('/inquiries/:id/respond', requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const b = parse(z.object({ response: z.string().trim().min(2).max(2000) }), req.body);
  const out = await tx(async (db) => {
    const i = await loadInquiry(db, req.params.id);
    if (!canManageProperty(req.user, i)) throw E.forbidden();
    if (i.status === 'closed') throw E.conflict('INQUIRY_CLOSED', 'This inquiry is closed');
    const { rows } = await db.query(`UPDATE inquiries SET response = $2, status = 'responded', responded_by = $3, updated_at = now() WHERE id = $1 RETURNING *`, [i.id, b.response, req.user.id]);
    await notify(db, i.prospect_id, { type: 'inquiry.responded', title: 'Your inquiry was answered', body: b.response.slice(0, 160), link: '/inquiries', email: true });
    return rows[0];
  });
  ok(res, out);
}));

router.post('/inquiries/:id/close', wrap(async (req, res) => {
  const i = await loadInquiry({ query }, req.params.id);
  if (!canManageProperty(req.user, i) && i.prospect_id !== req.user.id) throw E.forbidden();
  const { rows } = await query(`UPDATE inquiries SET status = 'closed', updated_at = now() WHERE id = $1 RETURNING *`, [i.id]);
  ok(res, rows[0]);
}));

// ── Site visits ──
const VISIT_FLOW = { requested: ['confirmed', 'cancelled'], confirmed: ['completed', 'cancelled', 'no_show'], completed: [], cancelled: [], no_show: [] };

router.post('/visits', requireRole('prospect', 'tenant'), wrap(async (req, res) => {
  const b = parse(z.object({
    listingId: z.string().uuid(), scheduledAt: z.string().datetime({ offset: true }), inquiryId: z.string().uuid().optional(), notes: z.string().max(500).optional(),
  }), req.body);
  const when = new Date(b.scheduledAt);
  const now = Date.now();
  if (when.getTime() < now + 60 * 60 * 1000) throw E.unprocessable('INVALID_SLOT', 'Visits must be booked at least 1 hour in advance');
  if (when.getTime() > now + 60 * 86400000) throw E.unprocessable('INVALID_SLOT', 'Visits can be booked up to 60 days ahead');
  const h = when.getUTCHours() + 5.5; // business hours checked in IST (UTC+5:30)
  if (h < 9 || h >= 19) throw E.unprocessable('INVALID_SLOT', 'Visits can be scheduled between 9:00 and 19:00 IST');
  const visit = await tx(async (db) => {
    const l = await loadListing(db, b.listingId);
    if (l.status !== 'published') throw E.conflict('LISTING_NOT_PUBLISHED', 'This listing is not accepting visits');
    const { rows } = await db.query(`INSERT INTO site_visits (listing_id, prospect_id, inquiry_id, scheduled_at, notes) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [l.id, req.user.id, b.inquiryId || null, when, b.notes || null]);
    await notify(db, l.broker_id || l.owner_id, { type: 'visit.requested', title: 'Site visit requested', body: `${req.user.full_name} requested a visit on ${when.toISOString().slice(0, 16).replace('T', ' ')} UTC`, link: '/inquiries' });
    return rows[0];
  });
  ok(res, visit, 201);
}));

router.get('/visits', wrap(async (req, res) => {
  const p = pageParams(req.query);
  const w = where();
  leadScope(req.user, w, 'v');
  if (req.query.status) w.add('v.status = ?', req.query.status);
  if (req.query.upcoming === 'true') w.add('v.scheduled_at >= now()');
  const from = `FROM site_visits v JOIN listings l ON l.id = v.listing_id JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id JOIN users pr ON pr.id = v.prospect_id`;
  const total = (await query(`SELECT count(*)::int n ${from} ${w.sql}`, w.params)).rows[0].n;
  const { rows } = await query(`SELECT v.*, l.title AS listing_title, p.name AS property_name, p.address, pr.full_name AS prospect_name
    ${from} ${w.sql} ORDER BY v.scheduled_at ASC LIMIT ${p.limit} OFFSET ${p.offset}`, w.params);
  ok(res, rows, 200, pageMeta(p, total));
}));

router.post('/visits/:id/status', wrap(async (req, res) => {
  const b = parse(z.object({ status: z.enum(['confirmed', 'completed', 'cancelled', 'no_show']), notes: z.string().max(500).optional() }), req.body);
  const out = await tx(async (db) => {
    const { rows } = await db.query(
      `SELECT v.*, p.owner_id, p.broker_id FROM site_visits v JOIN listings l ON l.id = v.listing_id JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id
        WHERE v.id = $1 FOR UPDATE OF v`, [req.params.id]);
    const v = rows[0];
    if (!v) throw E.notFound('Site visit');
    const manager = canManageProperty(req.user, v);
    const ownVisit = v.prospect_id === req.user.id;
    if (!manager && !(ownVisit && b.status === 'cancelled')) throw E.forbidden();
    if (!VISIT_FLOW[v.status].includes(b.status)) throw E.conflict('INVALID_TRANSITION', `Visit cannot move from ${v.status} to ${b.status}`);
    const upd = await db.query(`UPDATE site_visits SET status = $2, notes = COALESCE($3, notes), updated_at = now() WHERE id = $1 RETURNING *`, [v.id, b.status, b.notes || null]);
    if (manager) await notify(db, v.prospect_id, { type: 'visit.updated', title: `Site visit ${b.status}`, body: `Your visit scheduled for ${new Date(v.scheduled_at).toISOString().slice(0, 16).replace('T', ' ')} UTC is now ${b.status}.`, link: '/inquiries', email: b.status === 'confirmed' });
    await audit(db, { actorId: req.user.id, action: 'visit.status_changed', entityType: 'site_visit', entityId: v.id, details: { from: v.status, to: b.status }, requestId: req.id });
    return upd.rows[0];
  });
  ok(res, out);
}));

module.exports = router;
