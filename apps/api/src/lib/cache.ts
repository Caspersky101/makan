/**
 * Small TTL cache. Same interface a Redis-backed cache will implement when REDIS_URL is
 * set (phase 2), so route code does not change.
 */
export interface Cache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  clear(): Promise<void>;
}

export function memoryCache(maxEntries = 2000): Cache {
  const store = new Map<string, { value: unknown; expires: number }>();
  return {
    async get<T>(key: string) {
      const hit = store.get(key);
      if (!hit) return undefined;
      if (hit.expires < Date.now()) { store.delete(key); return undefined; }
      return hit.value as T;
    },
    async set(key, value, ttl) {
      if (store.size >= maxEntries) store.delete(store.keys().next().value!);
      store.set(key, { value, expires: Date.now() + ttl * 1000 });
    },
    async clear() { store.clear(); },
  };
}
