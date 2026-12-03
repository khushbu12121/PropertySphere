const config = require('./config');
const logger = require('./lib/logger');
const { createApp } = require('./app');
const { pool } = require('./lib/db');
const cache = require('./lib/cache');

const server = createApp().listen(config.port, () => logger.info('api_started', { port: config.port, env: config.env }));

// Graceful shutdown: stop accepting connections, finish in-flight requests, close pools.
function shutdown(signal) {
  logger.info('shutdown_initiated', { signal });
  server.close(async () => {
    await pool.end().catch(() => {});
    await cache.quit();
    logger.info('shutdown_complete');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
