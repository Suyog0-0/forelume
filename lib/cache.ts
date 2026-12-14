interface CacheEntry<T> {
  value: T;
  storedAt: number;
  freshUntil: number;
  staleUntil: number;
}

export interface CacheOptions {
  freshMs: number;
  staleMs?: number;
  forceRefresh?: boolean;
  refreshCooldownMs?: number;
  allowStaleOnError?: boolean;
}

const MAX_ENTRIES = 250;
const store = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

function pruneIfNeeded(): void {
  if (store.size < MAX_ENTRIES) return;
  const now = Date.now();
  for (const [key, entry] of store) {
    if (entry.staleUntil <= now) store.delete(key);
  }
  while (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
}

function setEntry<T>(key: string, value: T, freshMs: number, staleMs: number): T {
  const now = Date.now();
  pruneIfNeeded();
  store.delete(key);
  store.set(key, {
    value,
    storedAt: now,
    freshUntil: now + Math.max(0, freshMs),
    staleUntil: now + Math.max(freshMs, staleMs),
  });
  return value;
}

/**
 * Coalesces concurrent misses for the same key, serves fresh cached values
 * without extra work, and optionally refreshes stale entries in the background.
 */
export async function cached<T>(key: string, loader: () => Promise<T>, options: CacheOptions): Promise<{ value: T; cacheState: "hit" | "stale" | "miss" }> {
  const now = Date.now();
  const staleMs = options.staleMs ?? options.freshMs;
  const existing = store.get(key) as CacheEntry<T> | undefined;
  const cooldownMs = options.refreshCooldownMs ?? 0;
  const withinRefreshCooldown = Boolean(existing && cooldownMs > 0 && now - existing.storedAt < cooldownMs);

  if ((!options.forceRefresh || withinRefreshCooldown) && existing) {
    if (now < existing.freshUntil || withinRefreshCooldown) {
      return { value: existing.value, cacheState: "hit" };
    }
    if (now < existing.staleUntil) {
      if (!inFlight.has(key)) {
        const refresh = loader()
          .then((freshValue) => setEntry(key, freshValue, options.freshMs, staleMs))
          .catch(() => undefined)
          .finally(() => {
            if (inFlight.get(key) === refresh) inFlight.delete(key);
          });
        inFlight.set(key, refresh);
      }
      return { value: existing.value, cacheState: "stale" };
    }
  }

  const running = inFlight.get(key) as Promise<T> | undefined;
  if (running) {
    return { value: await running, cacheState: "miss" };
  }

  const request = loader()
    .then((freshValue) => setEntry(key, freshValue, options.freshMs, staleMs))
    .finally(() => {
      if (inFlight.get(key) === request) inFlight.delete(key);
    });
  inFlight.set(key, request);

  try {
    return { value: await request, cacheState: "miss" };
  } catch (error) {
    if (options.allowStaleOnError && existing && Date.now() < existing.staleUntil) {
      return { value: existing.value, cacheState: "stale" };
    }
    throw error;
  }
}

export function clearServerCache(prefix?: string): void {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}
