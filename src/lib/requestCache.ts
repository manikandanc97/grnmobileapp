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

const inFlightRequests = new Map<string, Promise<unknown>>();
const ttlCache = new Map<string, TtlEntry<unknown>>();

function buildScopedKey(userId: string, key: string): string {
  const safeUser = userId && userId.trim() ? userId.trim() : 'anonymous';
  return `${safeUser}::${key}`;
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
    if (entry && entry.userId === userId && Date.now() < entry.expiresAt) {
      return Promise.resolve(entry.value);
    }
  }

  return dedupeInFlight(userId, key, async () => {
    const result = await fetcher();
    if (ttlMs > 0 && userId) {
      ttlCache.set(scopedKey, {
        value: result,
        expiresAt: Date.now() + ttlMs,
        userId,
      });
    }
    return result;
  });
}

/**
 * Invalidate all TTL cache entries matching a key prefix (across users or for a specific user).
 */
export function invalidateRequestCache(keyPrefix: string, userId?: string): void {
  for (const [k, entry] of ttlCache.entries()) {
    if (userId && entry.userId !== userId) continue;
    const sepIdx = k.indexOf('::');
    const rawKey = sepIdx >= 0 ? k.slice(sepIdx + 2) : k;
    if (rawKey.startsWith(keyPrefix)) {
      ttlCache.delete(k);
    }
  }
}

/**
 * Clear all in-flight and TTL caches (e.g. on sign-out or account switch).
 */
export function clearAllRequestCaches(): void {
  inFlightRequests.clear();
  ttlCache.clear();
}
