export class ApiError extends Error {
  constructor(message: string, public status: number, public data?: unknown) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;
async function tryRefresh(): Promise<boolean> {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'include', headers: { 'x-cc-csrf': '1' } })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

type Opts = Omit<RequestInit, 'body'> & { body?: unknown; retry?: boolean };

/** Same-origin JSON client. Adds CSRF header, refreshes the session once on 401. */
export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    ...opts,
    credentials: 'include',
    headers: { ...(isForm ? {} : { 'content-type': 'application/json' }), 'x-cc-csrf': '1', ...(opts.headers ?? {}) },
    body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
  });
  if (res.status === 401 && opts.retry !== false && !path.startsWith('/auth/')) {
    if (await tryRefresh()) return api<T>(path, { ...opts, retry: false });
  }
  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok) {
    const d = data as { message?: string | string[]; errors?: { path: string; message: string }[] } | null;
    let msg = Array.isArray(d?.message) ? d!.message.join(', ') : d?.message ?? res.statusText;
    if (d?.errors?.length) msg += ': ' + d.errors.map((e) => `${e.path} ${e.message}`).join('; ');
    throw new ApiError(msg || 'Request failed', res.status, data);
  }
  return data as T;
}

function safeJson(t: string) {
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}

export const qs = (o: Record<string, string | number | boolean | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
