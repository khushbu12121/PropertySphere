// Property & lease documents. Files are only served through this authorized endpoint (never a public static path).
const router = require('express').Router();
const multer = require('multer');
const { z } = require('zod');
const config = require('../config');
const { query } = require('../lib/db');
const { ok, wrap, parse } = require('../lib/http');
const { E } = require('../lib/errors');
const { canManageProperty, loadProperty, loadLeaseCtx, isLeaseManager } = require('../lib/access');
const { audit } = require('../lib/audit');
const storage = require('../integrations/storage');

const ALLOWED = { 'application/pdf': '%PDF', 'image/png': '\x89PNG', 'image/jpeg': '\xff\xd8\xff', 'image/webp': 'RIFF', 'text/plain': null };
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 1 } });

// Central read rule for documents (used by list + download).
async function docContext(db, doc) {
  if (doc.lease_id) {
    const l = await loadLeaseCtx(db, doc.lease_id);
    return { owner_id: l.owner_id, broker_id: l.broker_id, tenantIds: [l.tenant_id] };
  }
  const p = await loadProperty(db, doc.property_id);
  const t = await db.query(`SELECT l.tenant_id FROM leases l JOIN units u ON u.id = l.unit_id WHERE u.property_id = $1 AND l.status = 'active'`, [p.id]);
  return { owner_id: p.owner_id, broker_id: p.broker_id, tenantIds: t.rows.map((r) => r.tenant_id) };
}

function canRead(user, doc, ctx) {
  if (user.role === 'admin' || doc.uploaded_by === user.id || canManageProperty(user, ctx)) return true;
  if (doc.visibility === 'public') return true;
  if (doc.visibility === 'lease_parties' && ctx.tenantIds.includes(user.id)) return true;
  return false;
}

router.post('/', upload.single('file'), wrap(async (req, res) => {
  if (!req.file) throw E.validation([{ path: 'file', message: 'file is required' }]);
  const b = parse(z.object({
    propertyId: z.string().uuid().optional(), leaseId: z.string().uuid().optional(),
    docType: z.enum(['title_deed', 'lease_contract', 'id_proof', 'inspection_report', 'invoice', 'floor_plan', 'image', 'other']),
    visibility: z.enum(['private', 'lease_parties', 'public']).default('private'),
  }).refine((x) => x.propertyId || x.leaseId, 'propertyId or leaseId is required'), req.body);
  const magic = ALLOWED[req.file.mimetype];
  if (magic === undefined) throw E.unprocessable('UNSUPPORTED_FILE', 'Only PDF, PNG, JPEG, WEBP and TXT files are allowed');
  if (magic && req.file.buffer.subarray(0, magic.length).toString('latin1') !== magic) throw E.unprocessable('FILE_MISMATCH', 'File content does not match its declared type');

  let propertyId = b.propertyId || null;
  if (b.leaseId) {
    const l = await loadLeaseCtx({ query }, b.leaseId);
    // Lease parties may upload; tenants may only upload to their own lease.
    if (!isLeaseManager(req.user, l) && l.tenant_id !== req.user.id) throw E.forbidden('You are not a party to this lease');
    propertyId = null;
  } else {
    const p = await loadProperty({ query }, propertyId);
    if (!canManageProperty(req.user, p)) throw E.forbidden('You do not manage this property');
  }
  const stored = await storage.put(req.file.buffer, req.file.originalname);
  const safeName = req.file.originalname.replace(/[^\w.\- ]+/g, '_').slice(0, 150);
  const { rows } = await query(
    `INSERT INTO documents (property_id, lease_id, uploaded_by, doc_type, file_name, storage_key, mime_type, size_bytes, checksum, visibility)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, property_id, lease_id, doc_type, file_name, mime_type, size_bytes, visibility, created_at`,
    [propertyId, b.leaseId || null, req.user.id, b.docType, safeName, stored.key, req.file.mimetype, stored.size, stored.checksum, b.visibility]);
  await audit(null, { actorId: req.user.id, action: 'document.uploaded', entityType: 'document', entityId: rows[0].id, details: { docType: b.docType, visibility: b.visibility }, requestId: req.id });
  ok(res, rows[0], 201);
}));

router.get('/', wrap(async (req, res) => {
  const q = parse(z.object({ propertyId: z.string().uuid().optional(), leaseId: z.string().uuid().optional() }).refine((x) => x.propertyId || x.leaseId, 'propertyId or leaseId is required'), req.query);
  const { rows } = await query(
    `SELECT d.*, u.full_name AS uploaded_by_name FROM documents d JOIN users u ON u.id = d.uploaded_by WHERE ${q.leaseId ? 'd.lease_id = $1' : 'd.property_id = $1'} ORDER BY d.created_at DESC`,
    [q.leaseId || q.propertyId]);
  if (!rows.length) return ok(res, []);
  const ctx = await docContext({ query }, rows[0]);
  const visible = rows.filter((d) => canRead(req.user, d, ctx)).map(({ storage_key: _k, checksum: _c, ...d }) => d);
  ok(res, visible);
}));

router.get('/:id/download', wrap(async (req, res) => {
  const doc = (await query(`SELECT * FROM documents WHERE id = $1`, [req.params.id])).rows[0];
  if (!doc) throw E.notFound('Document');
  const ctx = await docContext({ query }, doc);
  if (!canRead(req.user, doc, ctx)) {
    await audit(null, { actorId: req.user.id, action: 'document.access_denied', entityType: 'document', entityId: doc.id, requestId: req.id });
    throw E.notFound('Document'); // do not reveal existence of private documents
  }
  const buf = await storage.get(doc.storage_key);
  await audit(null, { actorId: req.user.id, action: 'document.downloaded', entityType: 'document', entityId: doc.id, requestId: req.id });
  res.set({ 'Content-Type': doc.mime_type, 'Content-Disposition': `attachment; filename="${doc.file_name}"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
  res.send(buf);
}));

router.delete('/:id', wrap(async (req, res) => {
  const doc = (await query(`SELECT * FROM documents WHERE id = $1`, [req.params.id])).rows[0];
  if (!doc) throw E.notFound('Document');
  const ctx = await docContext({ query }, doc);
  if (!(req.user.role === 'admin' || doc.uploaded_by === req.user.id || canManageProperty(req.user, ctx))) throw E.forbidden();
  await query(`DELETE FROM documents WHERE id = $1`, [doc.id]);
  await storage.remove(doc.storage_key);
  await audit(null, { actorId: req.user.id, action: 'document.deleted', entityType: 'document', entityId: doc.id, requestId: req.id });
  ok(res, { deleted: true });
}));

module.exports = router;
