/**
 * Account-scoped in-flight request deduplication and short-TTL response coalescing.
 * Prevents duplicate concurrent Supabase queries across mounted screens/hooks and
 * eliminates redundant refetches during rapid screen transitions.
 */

interface TtlEntry<T> {
  value: T;
  expiresAt: number;
  userId: string;
}

const MAX_TTL_CACHE_ENTRIES = 120;

const inFlightRequests = new Map<string, Promise<unknown>>();
const ttlCache = new Map<string, TtlEntry<unknown>>();
const mutationEpochs = new Map<string, number>();
const invalidationVersions = new Map<string, number>();
let globalInvalidationVersion = 0;

function bumpInvalidationVersion(scopedKey: string): void {
  invalidationVersions.set(scopedKey, (invalidationVersions.get(scopedKey) ?? 0) + 1);
}

function getInvalidationSnapshot(scopedKey: string): { global: number; key: number } {
  return {
    global: globalInvalidationVersion,
    key: invalidationVersions.get(scopedKey) ?? 0,
  };
}

function isInvalidatedSince(
  scopedKey: string,
  snapshot: { global: number; key: number },
): boolean {
  return (
    globalInvalidationVersion !== snapshot.global ||
    (invalidationVersions.get(scopedKey) ?? 0) !== snapshot.key
  );
}

function evictExpiredAndExcessTtlEntries(now: number): void {
  for (const [k, entry] of ttlCache.entries()) {
    if (now >= entry.expiresAt) {
      ttlCache.delete(k);
    }
  }
  while (ttlCache.size >= MAX_TTL_CACHE_ENTRIES) {
    const oldestKey = ttlCache.keys().next().value;
    if (!oldestKey) break;
    ttlCache.delete(oldestKey);
  }
}

function setTtlEntry<T>(scopedKey: string, entry: TtlEntry<T>): void {
  if (ttlCache.has(scopedKey)) {
    ttlCache.delete(scopedKey);
  }
  evictExpiredAndExcessTtlEntries(Date.now());
  ttlCache.set(scopedKey, entry);
}

function buildScopedKey(userId: string, key: string): string {
  const safeUser = userId && userId.trim() ? userId.trim() : 'anonymous';
  return `${safeUser}::${key}`;
}

/**
 * Increment a monotonic mutation epoch for a user+entity scope so in-flight
 * network fetches started before a local mutation cannot overwrite newer state.
 */
export function bumpMutationEpoch(userId: string, scope: string): number {
  const scopedKey = buildScopedKey(userId, scope);
  const next = (mutationEpochs.get(scopedKey) ?? 0) + 1;
  mutationEpochs.set(scopedKey, next);
  return next;
}

export function getMutationEpoch(userId: string, scope: string): number {
  return mutationEpochs.get(buildScopedKey(userId, scope)) ?? 0;
}

/**
 * Deduplicate concurrent identical async operations for the same user & key.
 */
export function dedupeInFlight<T>(
  userId: string,
  key: string,
  fetcher: () => Promise<T>,
): Promise<T> {
  const scopedKey = buildScopedKey(userId, key);
  const existing = inFlightRequests.get(scopedKey) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }

  const promise = fetcher().finally(() => {
    if (inFlightRequests.get(scopedKey) === promise) {
      inFlightRequests.delete(scopedKey);
    }
  });

  inFlightRequests.set(scopedKey, promise);
  return promise;
}

/**
 * Synchronously peek at a fresh short-TTL cached entry for this user without
 * triggering a network fetch. Returns undefined if missing, expired, or owned
 * by a different user.
 */
export function peekShortTtl<T>(userId: string, key: string): T | undefined {
  if (!userId) return undefined;
  const scopedKey = buildScopedKey(userId, key);
  const entry = ttlCache.get(scopedKey) as TtlEntry<T> | undefined;
  if (!entry) return undefined;
  if (entry.userId !== userId || Date.now() >= entry.expiresAt) {
    ttlCache.delete(scopedKey);
    return undefined;
  }
  return entry.value;
}

/**
 * Return a short-lived cached result if still fresh for this user, otherwise
 * deduplicate and execute the fetcher.
 */
export function getWithShortTtl<T>(
  userId: string,
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
  forceRefresh = false,
): Promise<T> {
  const scopedKey = buildScopedKey(userId, key);
  if (!forceRefresh && ttlMs > 0 && userId) {
    const entry = ttlCache.get(scopedKey) as TtlEntry<T> | undefined;
    if (entry) {
      if (entry.userId === userId && Date.now() < entry.expiresAt) {
        // Refresh LRU position
        ttlCache.delete(scopedKey);
        ttlCache.set(scopedKey, entry);
        return Promise.resolve(entry.value);
      }
      ttlCache.delete(scopedKey);
    }
  }

  return dedupeInFlight(userId, key, async () => {
    const snapshot = getInvalidationSnapshot(scopedKey);
    const result = await fetcher();
    if (ttlMs > 0 && userId && !isInvalidatedSince(scopedKey, snapshot)) {
      setTtlEntry(scopedKey, {
        value: result,
        expiresAt: Date.now() + ttlMs,
        userId,
      });
    }
    return result;
  });
}

/**
 * Seed a short-TTL cache entry directly (e.g., from a paginated list fetch)
 * for an authenticated user without triggering an extra network request.
 */
export function primeShortTtl<T>(
  userId: string,
  key: string,
  value: T,
  ttlMs: number,
): void {
  if (!userId || ttlMs <= 0) return;
  const scopedKey = buildScopedKey(userId, key);
  setTtlEntry(scopedKey, {
    value,
    expiresAt: Date.now() + ttlMs,
    userId,
  });
}

/**
 * Invalidate all TTL cache entries matching a key prefix (across users or for a specific user).
 * Also marks matching in-flight requests so stale responses cannot overwrite the cache.
 */
export function invalidateRequestCache(keyPrefix: string, userId?: string): void {
  const matchesPrefix = (scopedKey: string): boolean => {
    const sepIdx = scopedKey.indexOf('::');
    const keyUser = sepIdx >= 0 ? scopedKey.slice(0, sepIdx) : '';
    if (userId && keyUser !== userId) return false;
    const rawKey = sepIdx >= 0 ? scopedKey.slice(sepIdx + 2) : scopedKey;
    return rawKey.startsWith(keyPrefix);
  };

  for (const [k, entry] of ttlCache.entries()) {
    if (userId && entry.userId !== userId) continue;
    if (matchesPrefix(k)) {
      ttlCache.delete(k);
      bumpInvalidationVersion(k);
    }
  }

  for (const k of inFlightRequests.keys()) {
    if (matchesPrefix(k)) {
      bumpInvalidationVersion(k);
    }
  }
}

/**
 * Clear all in-flight and TTL caches (e.g. on sign-out or account switch).
 */
export function clearAllRequestCaches(): void {
  globalInvalidationVersion += 1;
  inFlightRequests.clear();
  ttlCache.clear();
  mutationEpochs.clear();
  invalidationVersions.clear();
}

/**
 * Fetch all rows across Supabase's 1000-row PostgREST cap using deterministic range pagination.
 * Falls back to a single-shot await when the query object is a test mock without `.range()`.
 */
export async function fetchAllSupabasePages<T>(
  buildQuery: (from: number, to: number) => any,
  pageSize = 1000,
): Promise<T[]> {
  const firstQuery = buildQuery(0, pageSize - 1);
  if (typeof firstQuery?.range !== 'function') {
    const { data, error } = await firstQuery;
    if (error) throw error;
    return (data ?? []) as T[];
  }

  const all: T[] = [];
  let from = 0;
  while (true) {
    const query = from === 0 ? firstQuery : buildQuery(from, from + pageSize - 1);
    const { data, error } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    all.push(...rows);
    if (rows.length < pageSize) {
      break;
    }
    from += pageSize;
  }
  return all;
}
