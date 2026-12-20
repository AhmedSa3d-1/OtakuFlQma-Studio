export const FIRESTORE_CACHE_TTL = {
  bootstrapMs: 60_000,
  seasonMs: 120_000,
  communityMs: 45_000,
} as const;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const inflightMap = new Map<string, Promise<unknown>>();

export function getCachedValue<T>(key: string, now = Date.now()): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (now >= entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setCachedValue<T>(
  key: string,
  value: T,
  ttlMs: number,
  now = Date.now()
): T {
  memoryCache.set(key, {
    value,
    expiresAt: now + Math.max(0, ttlMs),
  });
  return value;
}

export async function getOrLoadCached<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  options?: { forceServer?: boolean }
): Promise<T> {
  const forceServer = Boolean(options?.forceServer);
  if (!forceServer) {
    const hit = getCachedValue<T>(key);
    if (hit !== null) {
      return hit;
    }
    const pending = inflightMap.get(key) as Promise<T> | undefined;
    if (pending) {
      return pending;
    }
  }

  const task = loader()
    .then((result) => {
      setCachedValue(key, result, ttlMs);
      return result;
    })
    .finally(() => {
      if (inflightMap.get(key) === task) {
        inflightMap.delete(key);
      }
    });

  inflightMap.set(key, task);
  return task;
}

export function invalidateFirestoreCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    inflightMap.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
  for (const key of Array.from(inflightMap.keys())) {
    if (key.startsWith(prefix)) {
      inflightMap.delete(key);
    }
  }
}

export function cacheSize(): number {
  return memoryCache.size;
}
