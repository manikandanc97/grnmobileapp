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
const mutationEpochs = new Map<string, number>();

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
  mutationEpochs.clear();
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
