// Notifications, dashboard summary and analytics (analytics computations are delegated to the FastAPI service).
const router = require('express').Router();
const { z } = require('zod');
const { query } = require('../lib/db');
const { ok, wrap, parse, pageParams, pageMeta, where } = require('../lib/http');
const { requireRole } = require('../lib/auth');
const { propertyVisibility, leaseVisibility } = require('../lib/access');
const analytics = require('../integrations/analyticsClient');
const rent = require('../lib/rent');

// ───────── Notifications (in-app) ─────────
router.get('/notifications', wrap(async (req, res) => {
  const p = pageParams(req.query);
  const unreadOnly = req.query.unread === 'true';
  const total = (await query(`SELECT count(*)::int n FROM notifications WHERE user_id = $1 ${unreadOnly ? 'AND read_at IS NULL' : ''}`, [req.user.id])).rows[0].n;
  const unread = (await query(`SELECT count(*)::int n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [req.user.id])).rows[0].n;
  const { rows } = await query(`SELECT * FROM notifications WHERE user_id = $1 ${unreadOnly ? 'AND read_at IS NULL' : ''} ORDER BY created_at DESC LIMIT ${p.limit} OFFSET ${p.offset}`, [req.user.id]);
  ok(res, rows, 200, { ...pageMeta(p, total), unread });
}));
router.post('/notifications/read-all', wrap(async (req, res) => {
  const r = await query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [req.user.id]);
  ok(res, { updated: r.rowCount });
}));
router.post('/notifications/:id/read', wrap(async (req, res) => {
  const r = await query(`UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND user_id = $2 RETURNING *`, [req.params.id, req.user.id]);
  ok(res, r.rows[0] || null);
}));

// ───────── Dashboard (role-aware KPIs) ─────────
router.get('/dashboard/summary', wrap(async (req, res) => {
  const u = req.user;
  const out = { role: u.role };
  if (['admin', 'owner', 'broker', 'facility_manager'].includes(u.role)) {
    const w = where().add('p.deleted_at IS NULL');
    propertyVisibility(u, w);
    const k = (await query(
      `SELECT count(DISTINCT p.id)::int AS properties, count(un.id)::int AS units,
              count(un.id) FILTER (WHERE un.status = 'occupied')::int AS occupied,
              count(un.id) FILTER (WHERE un.status = 'vacant')::int AS vacant,
              count(un.id) FILTER (WHERE un.status = 'reserved')::int AS reserved,
              COALESCE(sum(un.monthly_rent) FILTER (WHERE un.status = 'occupied'),0) AS monthly_rent_roll
         FROM properties p LEFT JOIN units un ON un.property_id = p.id ${w.sql}`, w.params)).rows[0];
    out.kpis = { ...k, occupancyRate: k.units ? rent.round2((k.occupied / k.units) * 100) : 0 };
    const lw = where(); leaseVisibility(u.role === 'facility_manager' ? { ...u, role: 'admin' } : u, lw);
    const money = (await query(
      `SELECT COALESCE(sum(s.amount_due + s.late_fee - s.amount_paid) FILTER (WHERE s.status = 'overdue'),0) AS arrears,
              COALESCE(sum(s.amount_paid) FILTER (WHERE date_trunc('month', s.due_date) = date_trunc('month', CURRENT_DATE)),0) AS collected_this_month,
              COALESCE(sum(s.amount_due) FILTER (WHERE date_trunc('month', s.due_date) = date_trunc('month', CURRENT_DATE) AND s.status <> 'waived'),0) AS due_this_month
         FROM rent_schedules s JOIN leases l ON l.id = s.lease_id JOIN units un ON un.id = l.unit_id JOIN properties p ON p.id = un.property_id ${lw.sql}`, lw.params)).rows[0];
    out.money = money;
    const pipeline = (await query(
      `SELECT (SELECT count(*)::int FROM inquiries i JOIN listings l ON l.id = i.listing_id JOIN units un ON un.id = l.unit_id JOIN properties p ON p.id = un.property_id ${w.sql} AND i.status = 'open') AS open_inquiries,
              (SELECT count(*)::int FROM applications a JOIN units un ON un.id = a.unit_id JOIN properties p ON p.id = un.property_id ${w.sql} AND a.status IN ('submitted','under_review')) AS pending_applications,
              (SELECT count(*)::int FROM site_visits v JOIN listings l ON l.id = v.listing_id JOIN units un ON un.id = l.unit_id JOIN properties p ON p.id = un.property_id ${w.sql} AND v.status IN ('requested','confirmed') AND v.scheduled_at >= now()) AS upcoming_visits,
              (SELECT count(*)::int FROM leases le JOIN units un ON un.id = le.unit_id JOIN properties p ON p.id = un.property_id ${w.sql} AND le.status = 'active' AND le.end_date <= CURRENT_DATE + 60) AS expiring_leases,
              (SELECT count(*)::int FROM maintenance_requests m JOIN properties p ON p.id = m.property_id ${w.sql} AND m.status NOT IN ('resolved','closed','cancelled')) AS open_maintenance`,
      w.params)).rows[0];
    out.pipeline = pipeline;
    out.maintenanceByStatus = (await query(`SELECT m.status, count(*)::int n FROM maintenance_requests m JOIN properties p ON p.id = m.property_id ${w.sql} GROUP BY 1`, w.params)).rows;
    out.unitsByCity = (await query(`SELECT p.city, count(un.id)::int units, count(un.id) FILTER (WHERE un.status='occupied')::int occupied FROM properties p JOIN units un ON un.property_id = p.id ${w.sql} GROUP BY 1 ORDER BY 2 DESC`, w.params)).rows;
  }
  if (['tenant', 'prospect'].includes(u.role)) {
    out.activeLease = (await query(
      `SELECT l.id, l.start_date, l.end_date, l.monthly_rent, l.status, u.unit_number, p.name AS property_name, p.address, p.image_url
         FROM leases l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id WHERE l.tenant_id = $1 AND l.status = 'active' ORDER BY l.start_date LIMIT 1`, [u.id])).rows[0] || null;
    out.nextDue = (await query(`SELECT s.* , (s.amount_due + s.late_fee - s.amount_paid) AS outstanding FROM rent_schedules s JOIN leases l ON l.id = s.lease_id
        WHERE l.tenant_id = $1 AND s.status IN ('pending','partially_paid','overdue') ORDER BY s.due_date LIMIT 1`, [u.id])).rows[0] || null;
    out.arrears = (await query(`SELECT COALESCE(sum(s.amount_due + s.late_fee - s.amount_paid),0) AS arrears FROM rent_schedules s JOIN leases l ON l.id = s.lease_id WHERE l.tenant_id = $1 AND s.status = 'overdue'`, [u.id])).rows[0].arrears;
    out.applications = (await query(`SELECT a.id, a.status, a.created_at, l.title FROM applications a JOIN listings l ON l.id = a.listing_id WHERE a.applicant_id = $1 ORDER BY a.created_at DESC LIMIT 5`, [u.id])).rows;
    out.openMaintenance = (await query(`SELECT count(*)::int n FROM maintenance_requests WHERE requested_by = $1 AND status NOT IN ('closed','cancelled')`, [u.id])).rows[0].n;
    out.upcomingVisits = (await query(`SELECT v.id, v.scheduled_at, v.status, l.title FROM site_visits v JOIN listings l ON l.id = v.listing_id WHERE v.prospect_id = $1 AND v.scheduled_at >= now() AND v.status IN ('requested','confirmed') ORDER BY v.scheduled_at LIMIT 5`, [u.id])).rows;
    out.pendingActions = (await query(`SELECT l.id, l.status, l.signature_status, d.status AS deposit_status, d.id AS deposit_id, d.amount - d.amount_paid AS deposit_due
        FROM leases l LEFT JOIN deposits d ON d.lease_id = l.id WHERE l.tenant_id = $1 AND l.status IN ('draft','pending_signature')`, [u.id])).rows;
  }
  ok(res, out);
}));

// ───────── Analytics (data from Postgres → computation in FastAPI) ─────────
router.get('/analytics/portfolio', requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const q = parse(z.object({ capRate: z.coerce.number().gt(0).max(0.2).optional(), propertyId: z.string().uuid().optional() }), req.query);
  const w = where().add('p.deleted_at IS NULL');
  propertyVisibility(req.user, w);
  if (q.propertyId) w.add('p.id = ?', q.propertyId);
  const props = (await query(`SELECT p.id, p.name, p.city, p.property_type, p.purchase_price, p.annual_operating_cost FROM properties p ${w.sql} ORDER BY p.name`, w.params)).rows;
  if (!props.length) return ok(res, { portfolio: null, properties: [], assumptions: null });
  const ids = props.map((p) => p.id);
  const [units, schedules, maint] = await Promise.all([
    query(`SELECT id, property_id, status, monthly_rent, area_sqft, bedrooms FROM units WHERE property_id = ANY($1)`, [ids]),
    query(`SELECT u.property_id, s.due_date, s.amount_due, s.amount_paid, s.late_fee, s.status FROM rent_schedules s JOIN leases l ON l.id = s.lease_id JOIN units u ON u.id = l.unit_id
            WHERE u.property_id = ANY($1) AND s.due_date <= CURRENT_DATE AND s.due_date > CURRENT_DATE - 365`, [ids]),
    query(`SELECT property_id, category, priority, status, COALESCE(actual_cost, estimated_cost, 0) AS cost, created_at, resolved_at FROM maintenance_requests WHERE property_id = ANY($1) AND created_at > now() - interval '365 days'`, [ids]),
  ]);
  const group = (rows) => rows.reduce((m, r) => ((m[r.property_id] = m[r.property_id] || []).push(r), m), {});
  const gu = group(units.rows); const gs = group(schedules.rows); const gm = group(maint.rows);
  const payload = {
    as_of: rent.today(),
    ...(q.capRate ? { assumptions: { cap_rate: q.capRate } } : {}),
    properties: props.map((p) => ({
      property_id: p.id, name: p.name, city: p.city, property_type: p.property_type,
      purchase_price: p.purchase_price, annual_operating_cost: Number(p.annual_operating_cost || 0),
      units: (gu[p.id] || []).map((u) => ({ unit_id: u.id, status: u.status, monthly_rent: u.monthly_rent, area_sqft: u.area_sqft, bedrooms: u.bedrooms })),
      rent_schedules: (gs[p.id] || []).map((s) => ({ due_date: s.due_date, amount_due: s.amount_due, amount_paid: s.amount_paid, late_fee: s.late_fee, status: s.status })),
      maintenance: (gm[p.id] || []).map((m) => ({ category: m.category, priority: m.priority, status: m.status, cost: m.cost, created_at: m.created_at, resolved_at: m.resolved_at })),
    })),
  };
  ok(res, await analytics.post('/analytics/portfolio', payload, { requestId: req.id }));
}));

router.get('/analytics/areas', wrap(async (req, res) => {
  const { rows } = await query(
    `SELECT l.id, p.latitude AS lat, p.longitude AS lng, p.city, l.asking_rent AS rent, u.bedrooms, u.area_sqft
       FROM listings l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id
      WHERE l.status = 'published' AND u.status = 'vacant' AND p.latitude IS NOT NULL AND p.deleted_at IS NULL`);
  if (!rows.length) return ok(res, { areas: [] });
  ok(res, await analytics.post('/geo/area-analytics', { items: rows, group_by: req.query.groupBy === 'grid' ? 'grid' : 'city', grid_km: 5 }, { requestId: req.id }));
}));

module.exports = router;
