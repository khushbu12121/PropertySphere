// Optional Redis cache. If Redis is not configured or is down, the API keeps working without caching.
const config = require('../config');
const logger = require('./logger');

let client = null;
if (config.redisUrl && !config.isTest) {
  const Redis = require('ioredis');
  client = new Redis(config.redisUrl, { lazyConnect: false, maxRetriesPerRequest: 1, enableOfflineQueue: false });
  client.on('error', (e) => logger.warn('redis_error', { err: e.message }));
}

async function get(key) {
  if (!client || client.status !== 'ready') return null;
  try { const v = await client.get(key); return v ? JSON.parse(v) : null; } catch { return null; }
}
async function set(key, value, ttlSec = 60) {
  if (!client || client.status !== 'ready') return;
  try { await client.set(key, JSON.stringify(value), 'EX', ttlSec); } catch { /* ignore */ }
}
async function bust(prefix) {
  if (!client || client.status !== 'ready') return;
  try {
    const keys = await client.keys(`${prefix}*`);
    if (keys.length) await client.del(keys);
  } catch { /* ignore */ }
}
const status = () => (client ? client.status : 'disabled');
const quit = async () => { if (client) await client.quit().catch(() => {}); };

module.exports = { get, set, bust, status, quit };
