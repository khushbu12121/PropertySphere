const router = require('express').Router();
const { z } = require('zod');
const { query, tx } = require('../lib/db');
const { ok, wrap, parse, pageParams, pageMeta, where } = require('../lib/http');
const { E } = require('../lib/errors');
const { requireRole } = require('../lib/auth');
const { canManageProperty, loadProperty } = require('../lib/access');
const { audit } = require('../lib/audit');
const { notify } = require('../lib/notify');

// Explicit state machine for maintenance requests.
const FLOW = {
  open: ['assigned', 'cancelled'],
  assigned: ['in_progress', 'on_hold', 'cancelled'],
  in_progress: ['on_hold', 'resolved'],
  on_hold: ['in_progress', 'cancelled'],
  resolved: ['closed', 'in_progress'],
  closed: [],
  cancelled: [],
};

function scope(user, w) {
  if (['admin', 'facility_manager'].includes(user.role)) return;
  if (user.role === 'owner') return w.add('p.owner_id = ?', user.id);
  if (user.role === 'broker') return w.add('p.broker_id = ?', user.id);
  w.add('(m.requested_by = ? OR l.tenant_id = ?)', user.id, user.id);
}

async function load(db, id, lock) {
  const { rows } = await db.query(
    `SELECT m.*, p.owner_id, p.broker_id, p.name AS property_name, l.tenant_id FROM maintenance_requests m JOIN properties p ON p.id = m.property_id
       LEFT JOIN leases l ON l.id = m.lease_id WHERE m.id = $1 ${lock ? 'FOR UPDATE OF m' : ''}`, [id]);
  if (!rows[0]) throw E.notFound('Maintenance request');
  return rows[0];
}

const canSee = (user, m) => ['admin', 'facility_manager'].includes(user.role) || canManageProperty(user, m) || m.requested_by === user.id || m.tenant_id === user.id;

router.get('/', wrap(async (req, res) => {
  const p = pageParams(req.query);
  const w = where();
  scope(req.user, w);
  if (req.query.status) w.add('m.status = ?', req.query.status);
  if (req.query.priority) w.add('m.priority = ?', req.query.priority);
  if (req.query.assignedToMe === 'true') w.add('m.assigned_to = ?', req.user.id);
  if (req.query.propertyId) w.add('m.property_id = ?', req.query.propertyId);
  const from = `FROM maintenance_requests m JOIN properties p ON p.id = m.property_id LEFT JOIN units u ON u.id = m.unit_id LEFT JOIN leases l ON l.id = m.lease_id
                JOIN users rq ON rq.id = m.requested_by LEFT JOIN users fm ON fm.id = m.assigned_to`;
  const total = (await query(`SELECT count(*)::int n ${from} ${w.sql}`, w.params)).rows[0].n;
  const { rows } = await query(
    `SELECT m.*, p.name AS property_name, u.unit_number, rq.full_name AS requested_by_name, fm.full_name AS assigned_to_name
     ${from} ${w.sql} ORDER BY CASE m.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
       CASE WHEN m.status IN ('closed','cancelled','resolved') THEN 1 ELSE 0 END, m.created_at DESC LIMIT ${p.limit} OFFSET ${p.offset}`, w.params);
  ok(res, rows, 200, pageMeta(p, total));
}));

router.get('/:id', wrap(async (req, res) => {
  const m = await load({ query }, req.params.id);
  if (!canSee(req.user, m)) throw E.forbidden();
  const { rows } = await query(`SELECT mu.*, u.full_name AS author_name FROM maintenance_updates mu LEFT JOIN users u ON u.id = mu.author_id WHERE request_id = $1 ORDER BY created_at`, [m.id]);
  ok(res, { ...m, updates: rows, allowedTransitions: FLOW[m.status] });
}));

router.post('/', requireRole('tenant', 'owner', 'admin', 'facility_manager', 'broker'), wrap(async (req, res) => {
  const b = parse(z.object({
    title: z.string().trim().min(4).max(150), description: z.string().trim().min(10).max(4000),
    category: z.enum(['plumbing', 'electrical', 'hvac', 'appliance', 'structural', 'pest', 'cleaning', 'general']).default('general'),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    leaseId: z.string().uuid().optional(), propertyId: z.string().uuid().optional(), unitId: z.string().uuid().optional(),
    estimatedCost: z.number().nonnegative().optional(),
  }), req.body);
  const out = await tx(async (db) => {
    let propertyId; let unitId = b.unitId || null; let leaseId = null;
    if (req.user.role === 'tenant') {
      // Tenants can only raise requests for a unit they currently lease.
      const { rows } = await db.query(
        `SELECT l.id, l.unit_id, u.property_id FROM leases l JOIN units u ON u.id = l.unit_id WHERE l.tenant_id = $1 AND l.status = 'active' ${b.leaseId ? 'AND l.id = $2' : ''} LIMIT 1`,
        b.leaseId ? [req.user.id, b.leaseId] : [req.user.id]);
      if (!rows[0]) throw E.forbidden('You need an active lease to raise a maintenance request');
      ({ property_id: propertyId, unit_id: unitId, id: leaseId } = rows[0]);
    } else {
      if (!b.propertyId) throw E.validation([{ path: 'propertyId', message: 'propertyId is required' }]);
      const prop = await loadProperty(db, b.propertyId);
      if (!['admin', 'facility_manager'].includes(req.user.role) && !canManageProperty(req.user, prop)) throw E.forbidden();
      propertyId = prop.id;
      if (unitId) {
        const u = (await db.query(`SELECT id FROM units WHERE id = $1 AND property_id = $2`, [unitId, propertyId])).rows[0];
        if (!u) throw E.unprocessable('INVALID_UNIT', 'Unit does not belong to this property');
        leaseId = (await db.query(`SELECT id FROM leases WHERE unit_id = $1 AND status = 'active' LIMIT 1`, [unitId])).rows[0]?.id || null;
      }
    }
    const { rows } = await db.query(
      `INSERT INTO maintenance_requests (property_id, unit_id, lease_id, requested_by, title, description, category, priority, estimated_cost)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [propertyId, unitId, leaseId, req.user.id, b.title, b.description, b.category, b.priority, b.estimatedCost ?? null]);
    await db.query(`INSERT INTO maintenance_updates (request_id, from_status, to_status, note, author_id) VALUES ($1,NULL,'open','Request created',$2)`, [rows[0].id, req.user.id]);
    const fms = await db.query(`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.code = 'facility_manager' AND u.is_active`);
    for (const f of fms.rows) await notify(db, f.id, { type: 'maintenance.new', title: `New ${b.priority} maintenance request`, body: b.title, link: '/maintenance', email: b.priority === 'urgent' });
    await audit(db, { actorId: req.user.id, action: 'maintenance.created', entityType: 'maintenance', entityId: rows[0].id, requestId: req.id });
    return rows[0];
  });
  ok(res, out, 201);
}));

router.post('/:id/assign', requireRole('admin', 'facility_manager'), wrap(async (req, res) => {
  const b = parse(z.object({ assigneeId: z.string().uuid(), note: z.string().max(500).optional(), estimatedCost: z.number().nonnegative().optional() }), req.body);
  const out = await tx(async (db) => {
    const m = await load(db, req.params.id, true);
    if (['resolved', 'closed', 'cancelled'].includes(m.status)) throw E.conflict('INVALID_TRANSITION', `Cannot assign a ${m.status} request`);
    const fm = (await db.query(`SELECT u.id, u.full_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1 AND r.code = 'facility_manager' AND u.is_active`, [b.assigneeId])).rows[0];
    if (!fm) throw E.unprocessable('INVALID_ASSIGNEE', 'Assignee must be an active facility manager');
    const next = m.status === 'open' ? 'assigned' : m.status;
    const { rows } = await db.query(`UPDATE maintenance_requests SET assigned_to = $2, status = $3, estimated_cost = COALESCE($4, estimated_cost), updated_at = now() WHERE id = $1 RETURNING *`,
      [m.id, fm.id, next, b.estimatedCost ?? null]);
    await db.query(`INSERT INTO maintenance_updates (request_id, from_status, to_status, note, author_id) VALUES ($1,$2,$3,$4,$5)`, [m.id, m.status, next, b.note || `Assigned to ${fm.full_name}`, req.user.id]);
    await notify(db, fm.id, { type: 'maintenance.assigned', title: 'Maintenance assigned to you', body: m.title, link: '/maintenance' });
    await notify(db, m.requested_by, { type: 'maintenance.assigned', title: 'Technician assigned', body: `${fm.full_name} will handle "${m.title}".`, link: '/maintenance' });
    return rows[0];
  });
  ok(res, out);
}));

router.post('/:id/status', wrap(async (req, res) => {
  const b = parse(z.object({ status: z.enum(['in_progress', 'on_hold', 'resolved', 'closed', 'cancelled']), note: z.string().max(1000).optional(), actualCost: z.number().nonnegative().optional() }), req.body);
  const out = await tx(async (db) => {
    const m = await load(db, req.params.id, true);
    const isRequester = m.requested_by === req.user.id || m.tenant_id === req.user.id;
    const isStaff = req.user.role === 'admin' || (req.user.role === 'facility_manager' && (m.assigned_to === req.user.id || !m.assigned_to));
    const isManager = canManageProperty(req.user, m);
    // Requesters may cancel an unassigned request or close/reopen after resolution; staff drive the work states.
    const requesterAllowed = isRequester && ((b.status === 'cancelled' && m.status === 'open') || (m.status === 'resolved' && ['closed', 'in_progress'].includes(b.status)));
    const managerAllowed = isManager && ['closed', 'cancelled'].includes(b.status);
    if (!canSee(req.user, m)) throw E.forbidden();
    if (!FLOW[m.status].includes(b.status)) throw E.conflict('INVALID_TRANSITION', `Request cannot move from ${m.status} to ${b.status}`, { allowed: FLOW[m.status] });
    if (!isStaff && !requesterAllowed && !managerAllowed) throw E.forbidden('You cannot make this status change');
    if (b.status === 'resolved' && b.actualCost === undefined && m.actual_cost === null) throw E.unprocessable('COST_REQUIRED', 'Record the actual cost (0 if none) when resolving');
    const { rows } = await db.query(
      `UPDATE maintenance_requests SET status = $2, actual_cost = COALESCE($3, actual_cost),
              resolved_at = CASE WHEN $2 = 'resolved' THEN now() WHEN $2 = 'in_progress' THEN NULL ELSE resolved_at END, updated_at = now()
        WHERE id = $1 RETURNING *`, [m.id, b.status, b.actualCost ?? null]);
    await db.query(`INSERT INTO maintenance_updates (request_id, from_status, to_status, note, author_id) VALUES ($1,$2,$3,$4,$5)`, [m.id, m.status, b.status, b.note || null, req.user.id]);
    if (m.requested_by !== req.user.id) await notify(db, m.requested_by, { type: 'maintenance.updated', title: `Maintenance ${b.status.replace('_', ' ')}`, body: `"${m.title}" is now ${b.status.replace('_', ' ')}.`, link: '/maintenance' });
    await audit(db, { actorId: req.user.id, action: 'maintenance.status_changed', entityType: 'maintenance', entityId: m.id, details: { from: m.status, to: b.status, actualCost: b.actualCost }, requestId: req.id });
    return rows[0];
  });
  ok(res, out);
}));

module.exports = { router, FLOW };
