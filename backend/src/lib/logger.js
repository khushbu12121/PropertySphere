// Minimal structured JSON logger (one line per event). Never log secrets or full request bodies.
const levels = { debug: 10, info: 20, warn: 30, error: 40 };
const min = levels[process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'error' : 'info')] || 20;

function log(level, msg, fields = {}) {
  if (levels[level] < min) return;
  const line = { ts: new Date().toISOString(), level, service: 'propertysphere-api', msg, ...fields };
  (level === 'error' ? process.stderr : process.stdout).write(JSON.stringify(line) + '\n');
}

module.exports = {
  debug: (m, f) => log('debug', m, f),
  info: (m, f) => log('info', m, f),
  warn: (m, f) => log('warn', m, f),
  error: (m, f) => log('error', m, f),
};
