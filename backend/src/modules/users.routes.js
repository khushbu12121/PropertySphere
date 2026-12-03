const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { query } = require('../lib/db');
const { ok, wrap, parse, pageParams, pageMeta, where } = require('../lib/http');
const { E } = require('../lib/errors');
const { requireRole, ROLES } = require('../lib/auth');
const { audit } = require('../lib/audit');

// Lightweight directory (id + name) used for assignment pickers, e.g. facility managers or brokers.
router.get('/directory', requireRole('admin', 'owner', 'broker', 'facility_manager'), wrap(async (req, res) => {
  const role = parse(z.enum(['facility_manager', 'broker', 'owner']), req.query.role);
  const { rows } = await query(
    `SELECT u.id, u.full_name, u.email FROM users u JOIN roles r ON r.id = u.role_id WHERE r.code = $1 AND u.is_active ORDER BY u.full_name`, [role]
  );
  ok(res, rows);
}));

router.use(requireRole('admin'));

router.get('/', wrap(async (req, res) => {
  const p = pageParams(req.query);
  const w = where();
  if (req.query.role) w.add('r.code = ?', req.query.role);
  if (req.query.q) w.add('(u.full_name ILIKE ? OR u.email ILIKE ?)', `%${req.query.q}%`, `%${req.query.q}%`);
  const base = `FROM users u JOIN roles r ON r.id = u.role_id ${w.sql}`;
  const total = (await query(`SELECT count(*)::int AS n ${base}`, w.params)).rows[0].n;
  const { rows } = await query(
    `SELECT u.id, u.email, u.full_name, u.phone, u.is_active, u.created_at, r.code AS role ${base}
     ORDER BY u.created_at DESC LIMIT ${p.limit} OFFSET ${p.offset}`, w.params
  );
  ok(res, rows, 200, pageMeta(p, total));
}));

router.post('/', wrap(async (req, res) => {
  const body = parse(z.object({
    email: z.string().trim().toLowerCase().email(),
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(20).optional(),
    role: z.enum(ROLES),
    password: z.string().min(8).max(128),
  }), req.body);
  const { rows } = await query(
    `INSERT INTO users (email, password_hash, full_name, phone, role_id) VALUES ($1,$2,$3,$4,(SELECT id FROM roles WHERE code=$5))
     RETURNING id, email, full_name, phone, is_active, created_at, $5::text AS role`,
    [body.email, await bcrypt.hash(body.password, 10), body.fullName, body.phone || null, body.role]
  );
  await audit(null, { actorId: req.user.id, action: 'user.created', entityType: 'user', entityId: rows[0].id, details: { role: body.role }, requestId: req.id });
  ok(res, rows[0], 201);
}));

router.patch('/:id', wrap(async (req, res) => {
  const body = parse(z.object({ role: z.enum(ROLES).optional(), isActive: z.boolean().optional(), fullName: z.string().min(2).max(120).optional() }), req.body);
  if (req.params.id === req.user.id && (body.isActive === false || (body.role && body.role !== 'admin')))
    throw E.unprocessable('SELF_LOCKOUT', 'You cannot deactivate or demote your own admin account');
  const { rows } = await query(
    `UPDATE users SET role_id = COALESCE((SELECT id FROM roles WHERE code = $2), role_id), is_active = COALESCE($3, is_active),
            full_name = COALESCE($4, full_name), updated_at = now()
      WHERE id = $1 RETURNING id, email, full_name, is_active, (SELECT code FROM roles WHERE id = role_id) AS role`,
    [req.params.id, body.role || null, body.isActive ?? null, body.fullName || null]
  );
  if (!rows[0]) throw E.notFound('User');
  if (body.isActive === false) await query(`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [req.params.id]);
  await audit(null, { actorId: req.user.id, action: 'user.updated', entityType: 'user', entityId: req.params.id, details: body, requestId: req.id });
  ok(res, rows[0]);
}));

module.exports = router;
