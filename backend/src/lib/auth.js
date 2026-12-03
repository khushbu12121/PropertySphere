const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const config = require('../config');
const { E } = require('./errors');
const { query } = require('./db');

const ROLES = ['admin', 'owner', 'broker', 'prospect', 'tenant', 'facility_manager'];

function signAccessToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, name: user.full_name }, config.jwtSecret, {
    expiresIn: config.accessTokenTtl,
    issuer: 'propertysphere',
  });
}

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');
const newRefreshToken = () => crypto.randomBytes(48).toString('base64url');

// Verifies the bearer token and re-checks the user is still active (supports revocation via deactivation).
async function authenticate(req, _res, next) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) throw E.unauthorized();
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret, { issuer: 'propertysphere' });
    } catch {
      throw E.unauthorized('Invalid or expired token');
    }
    const { rows } = await query(
      `SELECT u.id, u.email, u.full_name, u.is_active, r.code AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
      [payload.sub]
    );
    const user = rows[0];
    if (!user || !user.is_active) throw E.unauthorized('Account is inactive');
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

// Optional auth: attaches req.user when a valid token is present, otherwise continues anonymously.
function optionalAuth(req, res, next) {
  if (!req.headers.authorization) return next();
  return authenticate(req, res, (err) => (err ? next() : next()));
}

const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(E.unauthorized());
  if (!roles.includes(req.user.role)) return next(E.forbidden());
  next();
};

module.exports = { ROLES, signAccessToken, hashToken, newRefreshToken, authenticate, optionalAuth, requireRole };
