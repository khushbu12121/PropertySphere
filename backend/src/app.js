const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const rateLimit = require('express-rate-limit');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const config = require('./config');
const logger = require('./lib/logger');
const { errorHandler, E } = require('./lib/errors');
const { pool } = require('./lib/db');
const cache = require('./lib/cache');
const { authenticate } = require('./lib/auth');

const metrics = { startedAt: Date.now(), requests: 0, errors5xx: 0, byRoute: {} };

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: config.corsOrigins, credentials: true, exposedHeaders: ['x-request-id', 'Idempotent-Replayed'] }));

  // Request ID + structured access log
  app.use((req, res, next) => {
    const incoming = req.get('x-request-id');
    req.id = incoming && /^[\w-]{6,64}$/.test(incoming) ? incoming : crypto.randomUUID();
    res.set('x-request-id', req.id);
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      metrics.requests++;
      if (res.statusCode >= 500) metrics.errors5xx++;
      const key = `${req.method} ${(req.route && req.baseUrl + req.route.path) || 'unmatched'}`;
      metrics.byRoute[key] = (metrics.byRoute[key] || 0) + 1;
      if (req.path !== '/health') logger.info('http_request', { requestId: req.id, method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, ms: Math.round(ms), userId: req.user && req.user.id });
    });
    next();
  });

  // Webhooks need the raw body for signature verification, so they are mounted before the JSON parser.
  app.use('/api/v1/integrations', require('./modules/integrations.routes'));
  app.use(express.json({ limit: '200kb' }));

  app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'propertysphere-api', uptimeSec: Math.round((Date.now() - metrics.startedAt) / 1000) }));
  app.get('/ready', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ready', database: 'up', redis: cache.status() });
    } catch {
      res.status(503).json({ status: 'not_ready', database: 'down' });
    }
  });
  app.get('/metrics', (_req, res) => res.json({ ...metrics, uptimeSec: Math.round((Date.now() - metrics.startedAt) / 1000), dbPool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount } }));

  const spec = YAML.parse(fs.readFileSync(path.join(__dirname, '..', 'openapi.yaml'), 'utf8'));
  app.get('/api/openapi.json', (_req, res) => res.json(spec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'PropertySphere API' }));

  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isTest ? 10000 : 50, standardHeaders: 'draft-7', legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts, please try again later' }, requestId: req.id }) });

  const v1 = express.Router();
  v1.use('/auth', authLimiter, require('./modules/auth.routes'));
  v1.use('/listings', require('./modules/listings.routes').router); // public search + authenticated management inside
  v1.use(authenticate);
  v1.use('/users', require('./modules/users.routes'));
  v1.use('/properties', require('./modules/properties.routes').router);
  v1.use('/maintenance', require('./modules/maintenance.routes').router);
  v1.use('/documents', require('./modules/documents.routes'));
  v1.use('/admin', require('./modules/admin.routes'));
  v1.use(require('./modules/leads.routes'));
  v1.use(require('./modules/rentals.routes'));
  v1.use(require('./modules/misc.routes'));
  app.use('/api/v1', v1);

  app.use((req, _res, next) => next(E.notFound(`Route ${req.method} ${req.path}`)));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
