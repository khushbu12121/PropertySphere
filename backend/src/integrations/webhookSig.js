// HMAC-SHA256 webhook signatures: header "t=<unix>,v1=<hex>" over "<t>.<rawBody>". 5-minute tolerance.
const crypto = require('crypto');
const config = require('../config');

function sign(rawBody, t = Math.floor(Date.now() / 1000), secret = config.webhookSecret) {
  const v1 = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

function verify(rawBody, header, secret = config.webhookSecret, toleranceSec = 300) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const t = Number(parts.t);
  if (!t || !parts.v1 || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { sign, verify };
