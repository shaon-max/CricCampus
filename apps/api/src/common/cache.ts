/** Tiny in-memory TTL cache for public read-heavy endpoints (leaderboards, dashboards). */
const store = new Map<string, { exp: number; value: unknown }>();

export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.exp > Date.now()) return hit.value as T;
  const value = await fn();
  store.set(key, { exp: Date.now() + ttlMs, value });
  return value;
}

export function invalidateCache(prefix = '') {
  for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}
