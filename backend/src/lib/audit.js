const { query } = require('./db');

// Append-only audit history for important changes. Accepts an optional transaction client.
async function audit(db, { actorId, action, entityType, entityId, details = {}, requestId }) {
  await (db || { query }).query(
    `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, request_id) VALUES ($1,$2,$3,$4,$5,$6)`,
    [actorId || null, action, entityType, entityId ? String(entityId) : null, details, requestId || null]
  );
}

module.exports = { audit };
