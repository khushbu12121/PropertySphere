// SIMULATED email adapter: writes messages to a local outbox log instead of sending them.
// Swap for SMTP/SES/SendGrid by implementing send() with the same signature.
const fs = require('fs/promises');
const path = require('path');
const config = require('../config');

async function send({ to, subject, body }) {
  if (!to) throw new Error('Recipient address missing');
  const file = path.join(path.resolve(config.storageDir), 'outbox', 'emails.log');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(file, JSON.stringify({ ts: new Date().toISOString(), to, subject, body }) + '\n');
  return { delivered: true, provider: 'local-outbox' };
}

module.exports = { name: 'local-outbox', send };
