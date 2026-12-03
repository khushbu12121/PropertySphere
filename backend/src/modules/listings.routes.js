const router = require('express').Router();
const { z } = require('zod');
const { query, tx } = require('../lib/db');
const { ok, wrap, parse, pageParams, pageMeta, where } = require('../lib/http');
const { E } = require('../lib/errors');
const { authenticate, optionalAuth, requireRole } = require('../lib/auth');
const { canManageProperty, assertManageProperty } = require('../lib/access');
const { audit } = require('../lib/audit');
const cache = require('../lib/cache');
const analytics = require('../integrations/analyticsClient');
const maps = require('../integrations/maps');

// Allowed manual transitions. 'leased' is set only by the lease engine on activation.
const TRANSITIONS = {
  draft: ['published', 'archived'],
  published: ['paused', 'archived'],
  paused: ['published', 'archived'],
  leased: ['archived', 'published'],
  archived: [],
};

const SELECT_CARD = `
  SELECT l.id, l.title, l.description, l.asking_rent, l.available_from, l.status, l.published_at, l.created_at,
         u.id AS unit_id, u.unit_number, u.bedrooms, u.bathrooms, u.area_sqft, u.security_deposit, u.status AS unit_status,
         p.id AS property_id, p.name AS property_name, p.property_type, p.address, p.city, p.state, p.latitude, p.longitude,
         p.image_url, p.amenities
    FROM listings l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id`;

// "Available" = published listing on a unit that is genuinely vacant (guards the incorrect-availability incident).
function publicFilters(q, w) {
  w.add(`l.status = 'published'`).add(`u.status = 'vacant'`).add('p.deleted_at IS NULL');
  if (q.city) w.add('lower(p.city) = lower(?)', q.city);
  if (q.type) w.add('p.property_type = ?', q.type);
  if (q.minRent) w.add('l.asking_rent >= ?', Number(q.minRent));
  if (q.maxRent) w.add('l.asking_rent <= ?', Number(q.maxRent));
  if (q.bedrooms) w.add('u.bedrooms >= ?', Number(q.bedrooms));
  if (q.availableBy) w.add('l.available_from <= ?', q.availableBy);
  if (q.q) w.add('(l.title ILIKE ? OR p.name ILIKE ? OR p.address ILIKE ?)', `%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
}

const searchSchema = z.object({
  city: z.string().max(80).optional(), type: z.enum(['apartment', 'house', 'villa', 'studio', 'commercial']).optional(),
  minRent: z.coerce.number().nonnegative().optional(), maxRent: z.coerce.number().positive().optional(),
  bedrooms: z.coerce.number().int().min(0).max(20).optional(), availableBy: z.string().date().optional(),
  q: z.string().max(100).optional(), sort: z.enum(['newest', 'rent_asc', 'rent_desc']).optional(),
  page: z.coerce.number().optional(), limit: z.coerce.number().optional(),
});

router.get('/', optionalAuth, wrap(async (req, res) => {
  const q = parse(searchSchema, req.query);
  const key = `listings:search:${JSON.stringify(q)}`;
  const cached = await cache.get(key);
  if (cached) { res.set('x-cache', 'HIT'); return ok(res, cached.rows, 200, cached.meta); }
  const p = pageParams(q);
  const w = where();
  publicFilters(q, w);
  const order = { newest: 'l.published_at DESC NULLS LAST', rent_asc: 'l.asking_rent ASC', rent_desc: 'l.asking_rent DESC' }[q.sort || 'newest'];
  const total = (await query(`SELECT count(*)::int n FROM listings l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id ${w.sql}`, w.params)).rows[0].n;
  const { rows } = await query(`${SELECT_CARD} ${w.sql} ORDER BY ${order}, l.id LIMIT ${p.limit} OFFSET ${p.offset}`, w.params);
  const meta = pageMeta(p, total);
  await cache.set(key, { rows, meta }, 60);
  res.set('x-cache', 'MISS');
  ok(res, rows, 200, meta);
}));

// Geospatial search: SQL bounding-box pre-filter (indexed), then exact haversine distance + ranking in the FastAPI geo service.
router.get('/nearby', wrap(async (req, res) => {
  const q = parse(searchSchema.extend({
    lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180), radiusKm: z.coerce.number().gt(0).max(100).default(10),
  }), req.query);
  const dLat = q.radiusKm / 111.32;
  const dLng = q.radiusKm / (111.32 * Math.max(Math.cos((q.lat * Math.PI) / 180), 0.01));
  const w = where();
  publicFilters(q, w);
  w.add('p.latitude BETWEEN ? AND ?', q.lat - dLat, q.lat + dLat).add('p.longitude BETWEEN ? AND ?', q.lng - dLng, q.lng + dLng);
  const { rows } = await query(`${SELECT_CARD} ${w.sql} LIMIT 2000`, w.params);
  const result = await analytics.post('/geo/search', {
    origin: { lat: q.lat, lng: q.lng }, radius_km: q.radiusKm, sort: 'distance',
    items: rows.map((r) => ({ id: r.id, lat: r.latitude, lng: r.longitude, rent: r.asking_rent, bedrooms: r.bedrooms, area_sqft: r.area_sqft, city: r.city })),
  }, { requestId: req.id });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const data = result.results.map((x) => ({ ...byId.get(x.id), distance_km: x.distance_km }));
  ok(res, data, 200, { origin: { lat: q.lat, lng: q.lng }, radiusKm: q.radiusKm, total: data.length, summary: result.summary });
}));

router.get('/manage', authenticate, requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const p = pageParams(req.query);
  const w = where().add('p.deleted_at IS NULL');
  if (req.user.role === 'owner') w.add('p.owner_id = ?', req.user.id);
  if (req.user.role === 'broker') w.add('p.broker_id = ?', req.user.id);
  if (req.query.status) w.add('l.status = ?', req.query.status);
  const total = (await query(`SELECT count(*)::int n FROM listings l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id ${w.sql}`, w.params)).rows[0].n;
  const { rows } = await query(
    `${SELECT_CARD.replace('SELECT l.id', `SELECT (SELECT count(*)::int FROM inquiries i WHERE i.listing_id = l.id) AS inquiry_count,
       (SELECT count(*)::int FROM applications a WHERE a.listing_id = l.id) AS application_count, l.id`)}
     ${w.sql} ORDER BY l.updated_at DESC LIMIT ${p.limit} OFFSET ${p.offset}`, w.params
  );
  ok(res, rows, 200, pageMeta(p, total));
}));

router.get('/:id', optionalAuth, wrap(async (req, res) => {
  const { rows } = await query(`${SELECT_CARD.replace('SELECT l.id', 'SELECT p.owner_id, p.broker_id, p.description AS property_description, p.year_built, l.id')} WHERE l.id = $1`, [req.params.id]);
  const l = rows[0];
  if (!l) throw E.notFound('Listing');
  const manager = req.user && canManageProperty(req.user, l);
  if (l.status !== 'published' && !manager) throw E.notFound('Listing');
  const { rows: similar } = await query(`${SELECT_CARD} WHERE l.status = 'published' AND u.status = 'vacant' AND lower(p.city) = lower($1) AND l.id <> $2 ORDER BY abs(l.asking_rent - $3) LIMIT 3`,
    [l.city, l.id, l.asking_rent]);
  let mine = null;
  if (req.user) {
    const a = await query(`SELECT id, status FROM applications WHERE listing_id = $1 AND applicant_id = $2 ORDER BY created_at DESC LIMIT 1`, [l.id, req.user.id]);
    mine = a.rows[0] || null;
  }
  const isAvailable = l.status === 'published' && l.unit_status === 'vacant';
  delete l.owner_id; delete l.broker_id;
  ok(res, { ...l, isAvailable, canManage: !!manager, myApplication: mine, mapUrl: l.latitude ? maps.osmLink(l.latitude, l.longitude) : null, similar });
}));

router.get('/:id/history', authenticate, requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const l = await loadListing({ query }, req.params.id);
  if (!canManageProperty(req.user, l)) throw E.forbidden();
  const { rows } = await query(`SELECT h.*, u.full_name AS changed_by_name FROM listing_history h LEFT JOIN users u ON u.id = h.changed_by WHERE listing_id = $1 ORDER BY changed_at DESC`, [l.id]);
  ok(res, rows);
}));

async function loadListing(db, id, lock = false) {
  const { rows } = await db.query(
    `SELECT l.*, u.status AS unit_status, u.property_id, p.owner_id, p.broker_id FROM listings l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id
      WHERE l.id = $1 ${lock ? 'FOR UPDATE OF l' : ''}`, [id]);
  if (!rows[0]) throw E.notFound('Listing');
  return rows[0];
}

const listingSchema = z.object({
  unitId: z.string().uuid(), title: z.string().trim().min(5).max(150), description: z.string().trim().max(4000).optional(),
  askingRent: z.number().positive(), availableFrom: z.string().date().optional(), publish: z.boolean().optional(),
});

router.post('/', authenticate, requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const b = parse(listingSchema, req.body);
  const listing = await tx(async (db) => {
    const unit = (await db.query(`SELECT * FROM units WHERE id = $1 FOR UPDATE`, [b.unitId])).rows[0];
    if (!unit) throw E.notFound('Unit');
    await assertManageProperty(db, req.user, unit.property_id);
    if (b.publish && unit.status !== 'vacant') throw E.conflict('UNIT_NOT_AVAILABLE', `Unit is ${unit.status} and cannot be published as available`);
    const status = b.publish ? 'published' : 'draft';
    const { rows } = await db.query(
      `INSERT INTO listings (unit_id, title, description, asking_rent, available_from, status, published_at, created_by)
       VALUES ($1,$2,$3,$4,COALESCE($5, CURRENT_DATE),$6,$7,$8) RETURNING *`,
      [unit.id, b.title, b.description || null, b.askingRent, b.availableFrom || null, status, b.publish ? new Date() : null, req.user.id]
    );
    await db.query(`INSERT INTO listing_history (listing_id, from_status, to_status, changed_by, note) VALUES ($1,NULL,$2,$3,'created')`, [rows[0].id, status, req.user.id]);
    await audit(db, { actorId: req.user.id, action: 'listing.created', entityType: 'listing', entityId: rows[0].id, requestId: req.id });
    return rows[0];
  });
  await cache.bust('listings:');
  ok(res, listing, 201);
}));

router.patch('/:id', authenticate, requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const b = parse(listingSchema.omit({ unitId: true, publish: true }).partial(), req.body);
  const l = await loadListing({ query }, req.params.id);
  if (!canManageProperty(req.user, l)) throw E.forbidden();
  const { rows } = await query(
    `UPDATE listings SET title = COALESCE($2,title), description = COALESCE($3,description), asking_rent = COALESCE($4,asking_rent),
            available_from = COALESCE($5,available_from), updated_at = now() WHERE id = $1 RETURNING *`,
    [l.id, b.title ?? null, b.description ?? null, b.askingRent ?? null, b.availableFrom ?? null]
  );
  await cache.bust('listings:');
  ok(res, rows[0]);
}));

router.post('/:id/status', authenticate, requireRole('admin', 'owner', 'broker'), wrap(async (req, res) => {
  const b = parse(z.object({ status: z.enum(['published', 'paused', 'archived']), note: z.string().max(300).optional() }), req.body);
  const updated = await tx(async (db) => {
    const l = await loadListing(db, req.params.id, true);
    if (!canManageProperty(req.user, l)) throw E.forbidden();
    if (!TRANSITIONS[l.status].includes(b.status))
      throw E.conflict('INVALID_TRANSITION', `Listing cannot move from ${l.status} to ${b.status}`, { allowed: TRANSITIONS[l.status] });
    if (b.status === 'published' && l.unit_status !== 'vacant')
      throw E.conflict('UNIT_NOT_AVAILABLE', `Unit is ${l.unit_status}; only vacant units can be published`);
    const { rows } = await db.query(
      `UPDATE listings SET status = $2, published_at = CASE WHEN $2 = 'published' THEN now() ELSE published_at END, updated_at = now() WHERE id = $1 RETURNING *`,
      [l.id, b.status]);
    await db.query(`INSERT INTO listing_history (listing_id, from_status, to_status, changed_by, note) VALUES ($1,$2,$3,$4,$5)`, [l.id, l.status, b.status, req.user.id, b.note || null]);
    await audit(db, { actorId: req.user.id, action: 'listing.status_changed', entityType: 'listing', entityId: l.id, details: { from: l.status, to: b.status }, requestId: req.id });
    return rows[0];
  });
  await cache.bust('listings:');
  ok(res, updated);
}));

module.exports = { router, loadListing };
