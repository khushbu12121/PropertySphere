// Central configuration. Values come from the environment; safe defaults are for local development only.
const env = process.env;
const isProd = env.NODE_ENV === 'production';

function required(name, fallback) {
  const v = env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing required env var ${name}`);
  return v;
}

const config = {
  env: env.NODE_ENV || 'development',
  isTest: env.NODE_ENV === 'test',
  port: Number(env.PORT || 4013),
  databaseUrl: required('DATABASE_URL', isProd ? undefined : 'postgres://postgres:postgres@localhost:5433/propertysphere'),
  redisUrl: env.REDIS_URL || '',
  jwtSecret: required('JWT_SECRET', isProd ? undefined : 'dev-only-insecure-jwt-secret-change-me'),
  accessTokenTtl: env.ACCESS_TOKEN_TTL || '15m',
  refreshTokenDays: Number(env.REFRESH_TOKEN_DAYS || 7),
  corsOrigins: (env.CORS_ORIGINS || 'http://localhost:3013').split(',').map((s) => s.trim()),
  analyticsUrl: env.ANALYTICS_URL || 'http://localhost:8013',
  analyticsTimeoutMs: Number(env.ANALYTICS_TIMEOUT_MS || 3000),
  storageDir: env.STORAGE_DIR || require('path').join(__dirname, '..', 'storage'),
  maxUploadBytes: Number(env.MAX_UPLOAD_BYTES || 5 * 1024 * 1024),
  webhookSecret: required('WEBHOOK_SECRET', isProd ? undefined : 'dev-only-webhook-secret'),
  rentGraceDays: Number(env.RENT_GRACE_DAYS || 5),
  lateFeePercent: Number(env.LATE_FEE_PERCENT || 5),
  jobPollMs: Number(env.JOB_POLL_MS || 5000),
};

module.exports = config;
