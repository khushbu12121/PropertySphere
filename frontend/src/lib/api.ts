// Typed fetch wrapper for the Express API: bearer token, transparent refresh on 401, consistent error objects.
export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4013/api/v1';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: any;
  requestId?: string;
  constructor(status: number, code: string, message: string, details?: any, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export interface Paged<T> { data: T[]; meta: { page: number; limit: number; total: number; totalPages: number; [k: string]: any } }

const store = {
  get access() { return typeof window === 'undefined' ? null : localStorage.getItem('ps_access'); },
  get refresh() { return typeof window === 'undefined' ? null : localStorage.getItem('ps_refresh'); },
  set(access: string, refresh: string) { localStorage.setItem('ps_access', access); localStorage.setItem('ps_refresh', refresh); },
  clear() { localStorage.removeItem('ps_access'); localStorage.removeItem('ps_refresh'); localStorage.removeItem('ps_user'); },
};
export const tokenStore = store;

let refreshing: Promise<boolean> | null = null;
async function tryRefresh(): Promise<boolean> {
  if (!store.refresh) return false;
  refreshing ??= (async () => {
    try {
      const r = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: store.refresh }) });
      if (!r.ok) return false;
      const j = await r.json();
      store.set(j.data.accessToken, j.data.refreshToken);
      return true;
    } catch { return false; } finally { setTimeout(() => { refreshing = null; }, 0); }
  })();
  return refreshing;
}

type Opts = { method?: string; body?: any; headers?: Record<string, string>; raw?: boolean; form?: FormData };

async function request<T>(path: string, opts: Opts = {}, retried = false): Promise<{ data: T; meta?: any }> {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (store.access) headers.Authorization = `Bearer ${store.access}`;
  if (opts.body !== undefined && !opts.form) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: opts.method || 'GET', headers, body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the PropertySphere API. Is the backend running?');
  }
  if (res.status === 401 && !retried && !path.startsWith('/auth/')) {
    if (await tryRefresh()) return request<T>(path, opts, true);
    store.clear();
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) window.location.href = '/login?expired=1';
  }
  if (opts.raw && res.ok) return { data: (await res.blob()) as any };
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    const e = json.error || {};
    throw new ApiError(res.status, e.code || 'ERROR', e.message || `Request failed (${res.status})`, e.details, json.requestId);
  }
  return { data: json.data as T, meta: json.meta };
}

export const api = {
  get: async <T>(p: string) => (await request<T>(p)).data,
  page: async <T>(p: string) => (await request<T[]>(p)) as Paged<T>,
  post: async <T>(p: string, body?: any, headers?: Record<string, string>) => (await request<T>(p, { method: 'POST', body: body ?? {}, headers })).data,
  patch: async <T>(p: string, body: any) => (await request<T>(p, { method: 'PATCH', body })).data,
  del: async <T>(p: string) => (await request<T>(p, { method: 'DELETE' })).data,
  upload: async <T>(p: string, form: FormData) => (await request<T>(p, { method: 'POST', form })).data,
  blob: async (p: string) => (await request<Blob>(p, { raw: true })).data,
};

export const qs = (o: Record<string, any>) => {
  const s = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') s.set(k, String(v)); });
  const str = s.toString();
  return str ? `?${str}` : '';
};

export const newIdempotencyKey = () => `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
