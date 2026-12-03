const router = require('express').Router();
const { z } = require('zod');
const { query, tx } = require('../lib/db');
const { ok, wrap, parse, pageParams, pageMeta, where } = require('../lib/http');
const { E } = require('../lib/errors');
const { requireRole } = require('../lib/auth');
const { propertyVisibility, assertManageProperty, loadProperty, canManageProperty } = require('../lib/access');
const { audit } = require('../lib/audit');
const cache = require('../lib/cache');
const maps = require('../integrations/maps');

const TYPES = ['apartment', 'house', 'villa', 'studio', 'commercial'];
const propertySchema = z.object({
  name: z.string().trim().min(3).max(150),
  description: z.string().trim().max(4000).optional(),
  propertyType: z.enum(TYPES),
  address: z.string().trim().min(3).max(300),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  postalCode: z.string().trim().max(12).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  imageUrl: z.string().url().max(500).optional(),
  amenities: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  yearBuilt: z.number().int().min(1800).max(2100).optional(),
  purchasePrice: z.number().nonnegative().optional(),
  annualOperatingCost: z.number().nonnegative().optional(),
  brokerId: z.string().uuid().nullable().optional(),
  ownerId: z.string().uuid().optional(),
});
const unitSchema = z.object({
  unitNumber: z.string().trim().min(1).max(20),
  bedrooms: z.number().int().min(0).max(20),
  bathrooms: z.number().int().min(0).max(20),
  areaSqft: z.number().int().positive().optional(),
  monthlyRent: z.number().positive(),
  securityDeposit: z.number().nonnegative(),
  status: z.enum(['vacant', 'maintenance']).optional(),
});

router.get('/', requireRole('admin', 'owner', 'broker', 'facility_manager', 'tenant'), wrap(async (req, res) => {
  const p = pageParams(req.query);
  const w = where().add('p.deleted_at IS NULL');
  propertyVisibility(req.user, w);
  if (req.query.city) w.add('lower(p.city) = lower(?)', req.query.city);
  if (req.query.type) w.add('p.property_type = ?', req.query.type);
  if (req.query.q) w.add('(p.name ILIKE ? OR p.address ILIKE ?)', `%${req.query.q}%`, `%${req.query.q}%`);
  const total = (await query(`SELECT count(*)::int n FROM properties p ${w.sql}`, w.params)).rows[0].n;
  const { rows } = await query(
    `SELECT p.*, o.full_name AS owner_name, b.full_name AS broker_name,
            (SELECT count(*)::int FROM units u WHERE u.property_id = p.id) AS unit_count,
            (SELECT count(*)::int FROM units u WHERE u.property_id = p.id AND u.status = 'occupied') AS occupied_count,
            (SELECT COALESCE(sum(u.monthly_rent),0) FROM units u WHERE u.property_id = p.id) AS potential_rent
       FROM properties p JOIN users o ON o.id = p.owner_id LEFT JOIN users b ON b.id = p.broker_id
       ${w.sql} ORDER BY p.created_at DESC LIMIT ${p.limit} OFFSET ${p.offset}`, w.params
  );
  ok(res, rows, 200, pageMeta(p, total));
}));

router.get('/:id', requireRole('admin', 'owner', 'broker', 'facility_manager', 'tenant'), wrap(async (req, res) => {
  const w = where().add('p.deleted_at IS NULL').add('p.id = ?', req.params.id);
  propertyVisibility(req.user, w);
  const { rows } = await query(
    `SELECT p.*, o.full_name AS owner_name, o.email AS owner_email, b.full_name AS broker_name
       FROM properties p JOIN users o ON o.id = p.owner_id LEFT JOIN users b ON b.id = p.broker_id ${w.sql}`, w.params
  );
  if (!rows[0]) throw E.notFound('Property');
  const prop = rows[0];
  const manager = canManageProperty(req.user, prop);
  const [units, ownership, listings] = await Promise.all([
    query(`SELECT u.*, (SELECT json_build_object('id', l.id, 'tenant_id', l.tenant_id, 'tenant_name', t.full_name, 'end_date', l.end_date)
                          FROM leases l JOIN users t ON t.id = l.tenant_id WHERE l.unit_id = u.id AND l.status = 'active' LIMIT 1) AS active_lease
             FROM units u WHERE u.property_id = $1 ORDER BY u.unit_number`, [prop.id]),
    manager ? query(`SELECT r.*, u.full_name AS owner_name FROM ownership_records r JOIN users u ON u.id = r.owner_id WHERE r.property_id = $1 ORDER BY r.start_date DESC`, [prop.id]) : { rows: [] },
    query(`SELECT l.id, l.unit_id, l.title, l.status, l.asking_rent, l.available_from FROM listings l JOIN units u ON u.id = l.unit_id WHERE u.property_id = $1 ORDER BY l.created_at DESC`, [prop.id]),
  ]);
  // Tenants only see their own unit's lease summary; hide other tenants' names.
  const unitRows = req.user.role === 'tenant'
    ? units.rows.map((u) => ({ ...u, active_lease: u.active_lease && u.active_lease.tenant_id === req.user.id ? u.active_lease : null }))
    : units.rows;
  if (!manager) { delete prop.purchase_price; delete prop.annual_operating_cost; }
  ok(res, { ...prop, canManage: manager, mapUrl: prop.latitude ? maps.osmLink(prop.latitude, prop.longitude) : null, units: unitRows, ownership: ownership.rows, listings: listings.rows });
}));

router.post('/', requireRole('admin', 'owner'), wrap(async (req, res) => {
  const b = parse(propertySchema, req.body);
  const ownerId = req.user.role === 'admin' && b.ownerId ? b.ownerId : req.user.id;
  // Map integration: fall back to the gazetteer city centroid when coordinates are not supplied.
  let { latitude, longitude } = b;
  if (latitude === undefined || longitude === undefined) {
    const g = maps.geocodeCity(b.city);
    if (g) ({ latitude, longitude } = g);
  }
  const prop = await tx(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO properties (owner_id, broker_id, name, description, property_type, address, city, state, postal_code, latitude, longitude,
                               image_url, amenities, year_built, purchase_price, annual_operating_cost)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [ownerId, b.brokerId || null, b.name, b.description || null, b.propertyType, b.address, b.city, b.state, b.postalCode || null,
        latitude ?? null, longitude ?? null, b.imageUrl || null, b.amenities || [], b.yearBuilt || null, b.purchasePrice ?? null, b.annualOperatingCost ?? 0]
    );
    await db.query(`INSERT INTO ownership_records (property_id, owner_id, share_percent, start_date) VALUES ($1,$2,100,CURRENT_DATE)`, [rows[0].id, ownerId]);
    await audit(db, { actorId: req.user.id, action: 'property.created', entityType: 'property', entityId: rows[0].id, requestId: req.id });
    return rows[0];
  });
  ok(res, prop, 201);
}));

router.patch('/:id', requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const b = parse(propertySchema.partial().omit({ ownerId: true }), req.body);
  // Brokers may edit marketing details but not ownership/financial fields or broker assignment.
  const prop = await assertManageProperty({ query }, req.user, req.params.id);
  if (req.user.role === 'broker' && (b.brokerId !== undefined || b.purchasePrice !== undefined || b.annualOperatingCost !== undefined))
    throw E.forbidden('Brokers cannot change broker assignment or financial fields');
  const map = { name: 'name', description: 'description', propertyType: 'property_type', address: 'address', city: 'city', state: 'state', postalCode: 'postal_code',
    latitude: 'latitude', longitude: 'longitude', imageUrl: 'image_url', amenities: 'amenities', yearBuilt: 'year_built', purchasePrice: 'purchase_price',
    annualOperatingCost: 'annual_operating_cost', brokerId: 'broker_id' };
  const sets = []; const vals = [prop.id];
  for (const [k, col] of Object.entries(map)) if (b[k] !== undefined) { vals.push(b[k]); sets.push(`${col} = $${vals.length}`); }
  if (!sets.length) return ok(res, prop);
  const { rows } = await query(`UPDATE properties SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`, vals);
  await audit(null, { actorId: req.user.id, action: 'property.updated', entityType: 'property', entityId: prop.id, details: { fields: Object.keys(b) }, requestId: req.id });
  await cache.bust('listings:');
  ok(res, rows[0]);
}));

router.delete('/:id', requireRole('admin', 'owner'), wrap(async (req, res) => {
  await tx(async (db) => {
    const prop = await assertManageProperty(db, req.user, req.params.id, { ownerOnly: true });
    const { rows } = await db.query(
      `SELECT count(*)::int n FROM leases l JOIN units u ON u.id = l.unit_id WHERE u.property_id = $1 AND l.status IN ('active','pending_signature','draft')`, [prop.id]
    );
    if (rows[0].n > 0) throw E.conflict('PROPERTY_HAS_LEASES', 'Cannot delete a property with active or pending leases');
    await db.query(`UPDATE properties SET deleted_at = now() WHERE id = $1`, [prop.id]);
    await db.query(`UPDATE listings SET status = 'archived', updated_at = now() WHERE unit_id IN (SELECT id FROM units WHERE property_id = $1) AND status IN ('draft','published','paused')`, [prop.id]);
    await audit(db, { actorId: req.user.id, action: 'property.deleted', entityType: 'property', entityId: prop.id, requestId: req.id });
  });
  await cache.bust('listings:');
  ok(res, { deleted: true });
}));

// ── Units ──
router.post('/:id/units', requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const b = parse(unitSchema, req.body);
  const prop = await assertManageProperty({ query }, req.user, req.params.id);
  const { rows } = await query(
    `INSERT INTO units (property_id, unit_number, bedrooms, bathrooms, area_sqft, monthly_rent, security_deposit, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [prop.id, b.unitNumber, b.bedrooms, b.bathrooms, b.areaSqft || null, b.monthlyRent, b.securityDeposit, b.status || 'vacant']
  );
  await audit(null, { actorId: req.user.id, action: 'unit.created', entityType: 'unit', entityId: rows[0].id, requestId: req.id });
  ok(res, rows[0], 201);
}));

router.patch('/:id/units/:unitId', requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const b = parse(unitSchema.partial(), req.body);
  const prop = await assertManageProperty({ query }, req.user, req.params.id);
  const cur = (await query(`SELECT * FROM units WHERE id = $1 AND property_id = $2`, [req.params.unitId, prop.id])).rows[0];
  if (!cur) throw E.notFound('Unit');
  // Occupancy status is owned by the lease engine; managers may only toggle vacant <-> maintenance.
  if (b.status && !['vacant', 'maintenance'].includes(cur.status))
    throw E.conflict('UNIT_STATUS_LOCKED', `Unit is ${cur.status}; its status is controlled by the lease lifecycle`);
  const { rows } = await query(
    `UPDATE units SET unit_number = COALESCE($2, unit_number), bedrooms = COALESCE($3, bedrooms), bathrooms = COALESCE($4, bathrooms),
            area_sqft = COALESCE($5, area_sqft), monthly_rent = COALESCE($6, monthly_rent), security_deposit = COALESCE($7, security_deposit),
            status = COALESCE($8, status), updated_at = now() WHERE id = $1 RETURNING *`,
    [cur.id, b.unitNumber ?? null, b.bedrooms ?? null, b.bathrooms ?? null, b.areaSqft ?? null, b.monthlyRent ?? null, b.securityDeposit ?? null, b.status ?? null]
  );
  await cache.bust('listings:');
  ok(res, rows[0]);
}));

router.delete('/:id/units/:unitId', requireRole('admin', 'owner'), wrap(async (req, res) => {
  const prop = await assertManageProperty({ query }, req.user, req.params.id, { ownerOnly: true });
  const used = (await query(`SELECT count(*)::int n FROM leases WHERE unit_id = $1`, [req.params.unitId])).rows[0].n;
  if (used) throw E.conflict('UNIT_HAS_HISTORY', 'Units with lease history cannot be deleted');
  const r = await query(`DELETE FROM units WHERE id = $1 AND property_id = $2`, [req.params.unitId, prop.id]);
  if (!r.rowCount) throw E.notFound('Unit');
  ok(res, { deleted: true });
}));

// ── Ownership records (transfer / co-ownership history) ──
router.post('/:id/ownership', requireRole('admin', 'owner'), wrap(async (req, res) => {
  const b = parse(z.object({ ownerId: z.string().uuid(), sharePercent: z.number().gt(0).max(100), startDate: z.string().date(), transfer: z.boolean().default(false) }), req.body);
  const rec = await tx(async (db) => {
    const prop = await assertManageProperty(db, req.user, req.params.id, { ownerOnly: true });
    const target = (await db.query(`SELECT 1 FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1 AND r.code = 'owner'`, [b.ownerId])).rows[0];
    if (!target) throw E.unprocessable('INVALID_OWNER', 'New owner must be a user with the Property Owner role');
    if (b.transfer) {
      await db.query(`UPDATE ownership_records SET end_date = $2 WHERE property_id = $1 AND end_date IS NULL`, [prop.id, b.startDate]);
      await db.query(`UPDATE properties SET owner_id = $2, updated_at = now() WHERE id = $1`, [prop.id, b.ownerId]);
    }
    const { rows } = await db.query(`INSERT INTO ownership_records (property_id, owner_id, share_percent, start_date) VALUES ($1,$2,$3,$4) RETURNING *`,
      [prop.id, b.ownerId, b.sharePercent, b.startDate]);
    await audit(db, { actorId: req.user.id, action: b.transfer ? 'property.ownership_transferred' : 'property.ownership_added', entityType: 'property', entityId: prop.id, details: b, requestId: req.id });
    return rows[0];
  });
  ok(res, rec, 201);
}));

module.exports = { router, loadProperty };
