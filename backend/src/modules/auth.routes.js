const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const config = require('../config');
const { query, tx } = require('../lib/db');
const { ok, wrap, parse } = require('../lib/http');
const { E } = require('../lib/errors');
const { signAccessToken, hashToken, newRefreshToken, authenticate } = require('../lib/auth');
const { audit } = require('../lib/audit');

const password = z.string().min(8, 'Password must be at least 8 characters').max(128)
  .regex(/[A-Za-z]/, 'Password must contain a letter').regex(/[0-9]/, 'Password must contain a number');

// Self-registration is limited to roles that may sign up publicly. Staff roles are created by an admin.
const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password,
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(20).optional(),
  role: z.enum(['prospect', 'owner']).default('prospect'),
});
const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) });

async function issueTokens(db, user) {
  const refresh = newRefreshToken();
  await db.query(`INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1,$2, now() + ($3 || ' days')::interval)`, [
    user.id, hashToken(refresh), String(config.refreshTokenDays),
  ]);
  return { accessToken: signAccessToken(user), refreshToken: refresh };
}

const publicUser = (u) => ({ id: u.id, email: u.email, fullName: u.full_name, role: u.role, phone: u.phone || null });

router.post('/register', wrap(async (req, res) => {
  const body = parse(registerSchema, req.body);
  const hash = await bcrypt.hash(body.password, 10);
  const result = await tx(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO users (email, password_hash, full_name, phone, role_id)
       VALUES ($1,$2,$3,$4,(SELECT id FROM roles WHERE code = $5))
       RETURNING id, email, full_name, phone, $5::text AS role`,
      [body.email, hash, body.fullName, body.phone || null, body.role]
    );
    const user = rows[0];
    await audit(db, { actorId: user.id, action: 'user.registered', entityType: 'user', entityId: user.id, requestId: req.id });
    return { user: publicUser(user), ...(await issueTokens(db, user)) };
  });
  ok(res, result, 201);
}));

router.post('/login', wrap(async (req, res) => {
  const body = parse(loginSchema, req.body);
  const { rows } = await query(
    `SELECT u.*, r.code AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE lower(u.email) = $1`, [body.email]
  );
  const user = rows[0];
  // Same error for unknown email and wrong password (no account enumeration).
  if (!user || !(await bcrypt.compare(body.password, user.password_hash))) throw E.unauthorized('Invalid email or password');
  if (!user.is_active) throw E.forbidden('This account has been deactivated');
  const tokens = await issueTokens({ query }, user);
  ok(res, { user: publicUser(user), ...tokens });
}));

// Refresh-token rotation: the presented token is revoked and a new pair is issued.
router.post('/refresh', wrap(async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
  const result = await tx(async (db) => {
    const { rows } = await db.query(
      `SELECT t.user_id FROM refresh_tokens t WHERE t.token_hash = $1 AND t.revoked_at IS NULL AND t.expires_at > now() FOR UPDATE`,
      [hashToken(refreshToken)]
    );
    if (!rows[0]) throw E.unauthorized('Refresh token is invalid or expired');
    const { rows: u } = await db.query(`SELECT u.*, r.code AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`, [rows[0].user_id]);
    if (!u[0] || !u[0].is_active) throw E.unauthorized('Account is inactive');
    await db.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1`, [hashToken(refreshToken)]);
    return { user: publicUser(u[0]), ...(await issueTokens(db, u[0])) };
  });
  ok(res, result);
}));

router.post('/logout', wrap(async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
  await query(`UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`, [hashToken(refreshToken)]);
  ok(res, { loggedOut: true });
}));

router.get('/me', authenticate, wrap(async (req, res) => {
  const { rows } = await query(`SELECT u.*, r.code AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`, [req.user.id]);
  ok(res, publicUser(rows[0]));
}));

router.patch('/me', authenticate, wrap(async (req, res) => {
  const body = parse(z.object({ fullName: z.string().trim().min(2).max(120).optional(), phone: z.string().trim().max(20).optional() }), req.body);
  const { rows } = await query(
    `UPDATE users SET full_name = COALESCE($2, full_name), phone = COALESCE($3, phone), updated_at = now() WHERE id = $1
     RETURNING id, email, full_name, phone`, [req.user.id, body.fullName || null, body.phone || null]
  );
  ok(res, publicUser({ ...rows[0], role: req.user.role }));
}));

router.post('/change-password', authenticate, wrap(async (req, res) => {
  const body = parse(z.object({ currentPassword: z.string().min(1), newPassword: password }), req.body);
  const { rows } = await query(`SELECT password_hash FROM users WHERE id = $1`, [req.user.id]);
  if (!(await bcrypt.compare(body.currentPassword, rows[0].password_hash))) throw E.unprocessable('WRONG_PASSWORD', 'Current password is incorrect');
  await tx(async (db) => {
    await db.query(`UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1`, [req.user.id, await bcrypt.hash(body.newPassword, 10)]);
    await db.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [req.user.id]);
    await audit(db, { actorId: req.user.id, action: 'user.password_changed', entityType: 'user', entityId: req.user.id, requestId: req.id });
  });
  ok(res, { changed: true });
}));

module.exports = router;
