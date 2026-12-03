// Resource-level authorization: ownership / brokerage / lease relationships are verified on every sensitive API.
const { E } = require('./errors');

// SQL predicate (on alias p = properties) limiting which properties a user may see in management views.
function propertyVisibility(user, w) {
  switch (user.role) {
    case 'admin':
    case 'facility_manager':
      return;
    case 'owner':
      w.add('p.owner_id = ?', user.id);
      return;
    case 'broker':
      w.add('p.broker_id = ?', user.id);
      return;
    case 'tenant':
      w.add(`EXISTS (SELECT 1 FROM units u2 JOIN leases l2 ON l2.unit_id = u2.id WHERE u2.property_id = p.id AND l2.tenant_id = ? AND l2.status = 'active')`, user.id);
      return;
    default:
      w.add('FALSE');
  }
}

const canManageProperty = (user, prop) =>
  user.role === 'admin' || (user.role === 'owner' && prop.owner_id === user.id) || (user.role === 'broker' && prop.broker_id === user.id);

async function loadProperty(db, id) {
  const { rows } = await db.query(`SELECT * FROM properties WHERE id = $1 AND deleted_at IS NULL`, [id]);
  if (!rows[0]) throw E.notFound('Property');
  return rows[0];
}

async function assertManageProperty(db, user, propertyId, { ownerOnly = false } = {}) {
  const prop = await loadProperty(db, propertyId);
  const allowed = ownerOnly ? user.role === 'admin' || prop.owner_id === user.id : canManageProperty(user, prop);
  if (!allowed) throw E.forbidden('You do not manage this property');
  return prop;
}

// Loads a lease with its property ownership context; lock=true takes a row lock for state changes.
async function loadLeaseCtx(db, leaseId, { lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT l.*, u.property_id, u.unit_number, p.owner_id, p.broker_id, p.name AS property_name
       FROM leases l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id
      WHERE l.id = $1 ${lock ? 'FOR UPDATE OF l' : ''}`,
    [leaseId]
  );
  if (!rows[0]) throw E.notFound('Lease');
  return rows[0];
}

const isLeaseManager = (user, lease) =>
  user.role === 'admin' || (user.role === 'owner' && lease.owner_id === user.id) || (user.role === 'broker' && lease.broker_id === user.id);

function assertLeaseRead(user, lease) {
  if (isLeaseManager(user, lease) || lease.tenant_id === user.id) return;
  throw E.forbidden('You are not a party to this lease');
}
function assertLeaseManage(user, lease) {
  if (!isLeaseManager(user, lease)) throw E.forbidden('Only the owner, assigned broker or admin can manage this lease');
}

// SQL predicate (alias l = leases, p = properties) for lease-scoped lists.
function leaseVisibility(user, w) {
  if (user.role === 'admin') return;
  if (user.role === 'owner') return w.add('p.owner_id = ?', user.id);
  if (user.role === 'broker') return w.add('p.broker_id = ?', user.id);
  if (user.role === 'tenant' || user.role === 'prospect') return w.add('l.tenant_id = ?', user.id);
  w.add('FALSE');
}

module.exports = {
  propertyVisibility, canManageProperty, loadProperty, assertManageProperty,
  loadLeaseCtx, isLeaseManager, assertLeaseRead, assertLeaseManage, leaseVisibility,
};
