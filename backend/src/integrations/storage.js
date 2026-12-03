// Object storage adapter. Default: local filesystem (S3-compatible adapter can be swapped in via the same interface).
// Files are stored under random keys, never under user-supplied names, and are only served through an authorized API.
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');

const base = () => path.resolve(config.storageDir);

async function put(buffer, originalName) {
  const ext = path.extname(originalName || '').toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 8);
  const key = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}${ext}`;
  const full = path.join(base(), key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, buffer);
  return { key, checksum: crypto.createHash('sha256').update(buffer).digest('hex'), size: buffer.length };
}

function resolve(key) {
  const full = path.resolve(base(), key);
  if (!full.startsWith(base() + path.sep)) throw new Error('Invalid storage key');
  return full;
}

async function get(key) { return fs.readFile(resolve(key)); }
async function remove(key) { await fs.rm(resolve(key), { force: true }); }

module.exports = { name: 'local-fs', put, get, remove, resolve };
