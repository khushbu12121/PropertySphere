// Response helpers, validation, pagination and async wrapper.
const { E } = require('./errors');

const ok = (res, data, status = 200, meta) =>
  res.status(status).json({ success: true, data, ...(meta ? { meta } : {}), requestId: res.req.id });

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function parse(schema, input) {
  const r = schema.safeParse(input);
  if (!r.success) throw E.validation(r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  return r.data;
}

function pageParams(q) {
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(q.limit, 10) || 20));
  return { page, limit, offset: (page - 1) * limit };
}

const pageMeta = (p, total) => ({ page: p.page, limit: p.limit, total, totalPages: Math.ceil(total / p.limit) });

// Tiny dynamic WHERE builder to keep filtering code readable and parameterised.
function where() {
  const parts = [];
  const params = [];
  return {
    add(sql, ...vals) {
      let s = sql;
      vals.forEach((v) => { params.push(v); s = s.replace('?', `$${params.length}`); });
      parts.push(s);
      return this;
    },
    param(v) { params.push(v); return `$${params.length}`; },
    get sql() { return parts.length ? `WHERE ${parts.join(' AND ')}` : ''; },
    params,
  };
}

module.exports = { ok, wrap, parse, pageParams, pageMeta, where };
