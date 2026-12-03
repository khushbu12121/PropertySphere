const logger = require('./logger');

class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const E = {
  badRequest: (msg, details) => new AppError(400, 'BAD_REQUEST', msg, details),
  validation: (details) => new AppError(422, 'VALIDATION_ERROR', 'Request validation failed', details),
  unauthorized: (msg = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', msg),
  forbidden: (msg = 'You do not have permission to perform this action') => new AppError(403, 'FORBIDDEN', msg),
  notFound: (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`),
  conflict: (code, msg, details) => new AppError(409, code, msg, details),
  unprocessable: (code, msg, details) => new AppError(422, code, msg, details),
  unavailable: (msg) => new AppError(503, 'SERVICE_UNAVAILABLE', msg),
};

// Map well-known PostgreSQL constraint violations to safe, meaningful API errors.
function fromPg(err) {
  const c = err.constraint || '';
  if (err.code === '23P01' && c === 'leases_no_overlap_active')
    return E.conflict('LEASE_OVERLAP', 'This unit already has an active lease that overlaps these dates');
  if (err.code === '23505') {
    if (c === 'applications_one_live_uq') return E.conflict('DUPLICATE_APPLICATION', 'You already have an active application for this listing');
    if (c === 'users_email_lower_uq') return E.conflict('EMAIL_TAKEN', 'An account with this email already exists');
    if (c === 'listings_one_live_per_unit') return E.conflict('LISTING_EXISTS', 'This unit already has a live listing');
    if (c === 'site_visits_slot_uq') return E.conflict('SLOT_TAKEN', 'This visit slot is already booked');
    if (c === 'units_property_id_unit_number_key') return E.conflict('UNIT_EXISTS', 'A unit with this number already exists in the property');
    if (c === 'leases_one_renewal_uq') return E.conflict('RENEWAL_EXISTS', 'A renewal already exists for this lease');
    if (c === 'leases_application_id_key') return E.conflict('LEASE_EXISTS', 'A lease has already been created for this application');
    return E.conflict('DUPLICATE', 'A conflicting record already exists');
  }
  if (err.code === '23503') return E.unprocessable('INVALID_REFERENCE', 'A referenced record does not exist');
  if (err.code === '23514') return E.unprocessable('CONSTRAINT_VIOLATION', 'The request violates a business constraint', { constraint: c });
  if (err.code === '22P02') return E.badRequest('Malformed identifier or value');
  return null;
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  let appErr = err instanceof AppError ? err : fromPg(err);
  if (!appErr && err.type === 'entity.parse.failed') appErr = E.badRequest('Malformed JSON body');
  if (!appErr && err.code === 'LIMIT_FILE_SIZE') appErr = new AppError(413, 'FILE_TOO_LARGE', 'Uploaded file is too large');
  if (!appErr) {
    logger.error('unhandled_error', { requestId: req.id, path: req.path, err: err.message, stack: err.stack });
    appErr = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again later.');
  } else if (appErr.status >= 500) {
    logger.error('server_error', { requestId: req.id, code: appErr.code, err: err.message });
  }
  res.status(appErr.status).json({
    success: false,
    error: { code: appErr.code, message: appErr.message, ...(appErr.details ? { details: appErr.details } : {}) },
    requestId: req.id,
  });
}

module.exports = { AppError, E, errorHandler, fromPg };
