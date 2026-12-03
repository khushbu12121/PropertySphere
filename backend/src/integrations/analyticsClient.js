// HTTP client for the FastAPI analytics/geo service: timeout + bounded retries.
// The calls are pure computations (no side effects), so retrying them is safe.
const config = require('../config');
const logger = require('../lib/logger');
const { E } = require('../lib/errors');

async function post(path, body, { retries = 2, requestId } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), config.analyticsTimeoutMs);
    try {
      const res = await fetch(`${config.analyticsUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(requestId ? { 'x-request-id': requestId } : {}) },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const json = await res.json().catch(() => ({}));
      if (res.status >= 400 && res.status < 500) throw E.unprocessable('ANALYTICS_REJECTED', 'Analytics service rejected the input', json.detail);
      if (!res.ok) throw new Error(`analytics ${res.status}`);
      return json;
    } catch (err) {
      if (err.status) throw err; // non-retryable client error
      lastErr = err;
      logger.warn('analytics_call_failed', { path, attempt, err: err.message, requestId });
      if (attempt < retries) await new Promise((r) => setTimeout(r, 150 * 2 ** attempt));
    } finally {
      clearTimeout(timer);
    }
  }
  throw E.unavailable(`Analytics service unavailable (${lastErr && lastErr.message})`);
}

module.exports = { post };
