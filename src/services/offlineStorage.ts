import AsyncStorage from '@react-native-async-storage/async-storage';
import { decryptLocalPayload, encryptLocalPayload } from '@/lib/localCipher';

export type CacheCoverage = 'full' | 'partial_page';

export interface CachedRecord<T> {
  data: T;
  cachedAt: string; // ISO string
  ownerId: string;
  expiresAt?: string; // Optional ISO expiry
  isTruncated?: boolean;
  totalCount?: number;
  coverage?: CacheCoverage;
}

const CACHE_KEY_PREFIX = '@grn_cache_';
const DEFAULT_MAX_ARRAY_ITEMS = 500;
const MAX_MEMORY_ENTRIES = 50;
const MAX_LAST_WRITTEN_ENTRIES = 40;
const MAX_PERSISTED_CACHE_KEYS_PER_USER = 80;

const memoryCache = new Map<string, CachedRecord<unknown>>();
const lastWrittenFingerprint = new Map<string, string>();

function fingerprintJson(raw: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${raw.length}:${(h >>> 0).toString(16)}`;
}

function setLastWrittenFingerprint(storageKey: string, fp: string): void {
  if (lastWrittenFingerprint.has(storageKey)) {
    lastWrittenFingerprint.delete(storageKey);
  }
  lastWrittenFingerprint.set(storageKey, fp);
  while (lastWrittenFingerprint.size > MAX_LAST_WRITTEN_ENTRIES) {
    const oldest = lastWrittenFingerprint.keys().next().value;
    if (!oldest) break;
    lastWrittenFingerprint.delete(oldest);
  }
}

/**
 * Returns a secure, account-isolated storage key
 */
function buildKey(userId: string, cacheKey: string): string {
  const safeUserId = userId && userId.trim() ? userId.trim() : 'anonymous';
  return `${CACHE_KEY_PREFIX}${safeUserId}_${cacheKey}`;
}

function boundCachePayload<T>(data: T): {
  bounded: T;
  isTruncated: boolean;
  totalCount?: number;
} {
  if (Array.isArray(data) && data.length > DEFAULT_MAX_ARRAY_ITEMS) {
    return {
      bounded: data.slice(0, DEFAULT_MAX_ARRAY_ITEMS) as unknown as T,
      isTruncated: true,
      totalCount: data.length,
    };
  }
  return { bounded: data, isTruncated: false };
}

function touchMemoryEntry(storageKey: string, record: CachedRecord<unknown>): void {
  if (memoryCache.has(storageKey)) {
    memoryCache.delete(storageKey);
  }
  memoryCache.set(storageKey, record);
  while (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (!oldestKey) break;
    memoryCache.delete(oldestKey);
  }
}

export const offlineStorage = {
  /**
   * Save data into encrypted durable local storage partitioned by user ID.
   * Deduplicates identical writes and bounds oversized list payloads.
   */
  async set<T>(
    userId: string,
    key: string,
    data: T,
    ttlMs?: number,
    options?: { coverage?: CacheCoverage; totalCount?: number },
  ): Promise<void> {
    if (!userId) return;
    try {
      const { bounded: boundedData, isTruncated, totalCount } = boundCachePayload(data);
      const resolvedTotalCount = options?.totalCount ?? totalCount;
      const resolvedCoverage: CacheCoverage =
        options?.coverage ?? (isTruncated ? 'partial_page' : 'full');
      const serializedData = JSON.stringify(boundedData);
      const dataFp = fingerprintJson(serializedData);
      const storageKey = buildKey(userId, key);

      const now = Date.now();
      const record: CachedRecord<T> = {
        data: boundedData,
        cachedAt: new Date(now).toISOString(),
        ownerId: userId,
        coverage: resolvedCoverage,
        ...(isTruncated ? { isTruncated: true } : {}),
        ...(resolvedTotalCount !== undefined ? { totalCount: resolvedTotalCount } : {}),
        ...(ttlMs && ttlMs > 0 ? { expiresAt: new Date(now + ttlMs).toISOString() } : {}),
      };

      touchMemoryEntry(storageKey, record);

      // Skip redundant encryption + AsyncStorage write if payload is identical and not setting a new TTL
      if (!ttlMs && !options?.coverage && lastWrittenFingerprint.get(storageKey) === dataFp) {
        return;
      }

      const encryptedPayloadJson =
        serializedData !== undefined
          ? `{"data":${serializedData},"cachedAt":${JSON.stringify(record.cachedAt)},"ownerId":${JSON.stringify(userId)},"coverage":${JSON.stringify(resolvedCoverage)}${
              isTruncated ? `,"isTruncated":true` : ''
            }${resolvedTotalCount !== undefined ? `,"totalCount":${resolvedTotalCount}` : ''}${
              record.expiresAt ? `,"expiresAt":${JSON.stringify(record.expiresAt)}` : ''
            }}`
          : JSON.stringify(record);

      const encrypted = await encryptLocalPayload(encryptedPayloadJson, userId);
      await AsyncStorage.setItem(storageKey, encrypted);
      setLastWrittenFingerprint(storageKey, dataFp);

      // Periodic bounded eviction of oldest cache-only entries (never touches @grn_queue_*)
      if (typeof AsyncStorage.getAllKeys === 'function' && memoryCache.size % 20 === 0) {
        void this.evictStaleCaches(userId);
      }
    } catch (err) {
      if (__DEV__) {
        console.warn(`[offlineStorage] Failed to set cache for key ${key}:`, err);
      }
    }
  },

  /**
   * Evict oldest cache entries when a user exceeds MAX_PERSISTED_CACHE_KEYS_PER_USER.
   * Strictly scoped to @grn_cache_ keys; NEVER touches offline queues.
   */
  async evictStaleCaches(userId: string): Promise<number> {
    if (!userId || typeof AsyncStorage.getAllKeys !== 'function') return 0;
    try {
      const userPrefix = `${CACHE_KEY_PREFIX}${userId}_`;
      const allKeys = await AsyncStorage.getAllKeys();
      const userCacheKeys = allKeys.filter((k) => k.startsWith(userPrefix));
      if (userCacheKeys.length <= MAX_PERSISTED_CACHE_KEYS_PER_USER) return 0;

      // Protect core list keys and offline financial settlement/salary keys from eviction
      const protectedExactSuffixes = ['sites_list', 'materials_all', 'expenses_all'];
      const protectedPrefixes = ['weekly_settlements_', 'site_salary_'];
      const isProtected = (k: string) =>
        protectedExactSuffixes.some((s) => k === `${userPrefix}${s}`) ||
        protectedPrefixes.some((p) => k.startsWith(`${userPrefix}${p}`));

      const now = Date.now();
      const expiredKeys: string[] = [];
      for (const [k, record] of memoryCache.entries()) {
        if (k.startsWith(userPrefix) && !isProtected(k) && record.expiresAt && now > Date.parse(record.expiresAt)) {
          expiredKeys.push(k);
        }
      }

      const evictable = userCacheKeys.filter((k) => !isProtected(k) && !expiredKeys.includes(k));
      const excess = userCacheKeys.length - MAX_PERSISTED_CACHE_KEYS_PER_USER;
      const neededAfterExpired = Math.max(0, excess - expiredKeys.length);
      const toRemove = [...expiredKeys, ...evictable.slice(0, neededAfterExpired)];
      if (toRemove.length === 0) return 0;

      for (const k of toRemove) {
        memoryCache.delete(k);
        lastWrittenFingerprint.delete(k);
      }
      if (typeof AsyncStorage.multiRemove === 'function') {
        await AsyncStorage.multiRemove(toRemove);
      } else {
        await Promise.all(toRemove.map((k) => AsyncStorage.removeItem(k)));
      }
      return toRemove.length;
    } catch {
      return 0;
    }
  },

  /**
   * Synchronous L1 memory-only cache write with strict account boundary.
   * Useful for seeding detail records from paginated list fetches without
   * incurring AsyncStorage encryption writes for every item.
   */
  setMemory<T>(userId: string, key: string, data: T, ttlMs?: number): void {
    if (!userId) return;
    const storageKey = buildKey(userId, key);
    const now = Date.now();
    const record: CachedRecord<T> = {
      data,
      cachedAt: new Date(now).toISOString(),
      ownerId: userId,
      coverage: 'full',
      ...(ttlMs && ttlMs > 0 ? { expiresAt: new Date(now + ttlMs).toISOString() } : {}),
    };
    touchMemoryEntry(storageKey, record);
  },

  /**
   * Synchronous L1 memory cache lookup with strict account boundary and expiry check.
   */
  getMemory<T>(userId: string, key: string, maxAgeMs?: number): CachedRecord<T> | null {
    if (!userId) return null;
    const storageKey = buildKey(userId, key);
    const mem = memoryCache.get(storageKey) as CachedRecord<T> | undefined;
    if (!mem) return null;
    if (mem.ownerId !== userId) {
      memoryCache.delete(storageKey);
      return null;
    }
    if (mem.expiresAt && Date.now() > Date.parse(mem.expiresAt)) {
      memoryCache.delete(storageKey);
      return null;
    }
    if (maxAgeMs && maxAgeMs > 0 && Date.now() - Date.parse(mem.cachedAt) > maxAgeMs) {
      return null;
    }
    return mem;
  },

  /**
   * Retrieve cached data. Migrates legacy plaintext/V1 records to GRN_ENC_V2 transparently.
   * Returns null if not found, expired, invalid, tampered, or belonging to another user.
   */
  async get<T>(userId: string, key: string, maxAgeMs?: number): Promise<CachedRecord<T> | null> {
    if (!userId) return null;
    try {
      const storageKey = buildKey(userId, key);
      const mem = memoryCache.get(storageKey) as CachedRecord<T> | undefined;
      if (mem) {
        if (mem.ownerId !== userId) {
          memoryCache.delete(storageKey);
          return null;
        }
        if (mem.expiresAt && Date.now() > Date.parse(mem.expiresAt)) {
          memoryCache.delete(storageKey);
          await AsyncStorage.removeItem(storageKey).catch(() => {});
          return null;
        }
        if (maxAgeMs && maxAgeMs > 0 && Date.now() - Date.parse(mem.cachedAt) > maxAgeMs) {
          return null;
        }
        return mem;
      }

      const raw = await AsyncStorage.getItem(storageKey);
      if (!raw) return null;

      const { plaintext, wasLegacy, needsMigration } = await decryptLocalPayload(raw, userId);
      const record = JSON.parse(plaintext) as CachedRecord<T>;
      if (!record || record.ownerId !== userId) {
        if (__DEV__) {
          console.warn(`[offlineStorage] Cross-account access blocked for key ${key}`);
        }
        return null;
      }

      if (record.expiresAt && Date.now() > Date.parse(record.expiresAt)) {
        await AsyncStorage.removeItem(storageKey).catch(() => {});
        return null;
      }

      touchMemoryEntry(storageKey, record);

      if (wasLegacy || needsMigration) {
        try {
          const encrypted = await encryptLocalPayload(JSON.stringify(record), userId);
          await AsyncStorage.setItem(storageKey, encrypted);
        } catch {
          // Non-fatal migration error
        }
      }

      if (maxAgeMs && maxAgeMs > 0 && Date.now() - Date.parse(record.cachedAt) > maxAgeMs) {
        return null;
      }

      return record;
    } catch (err) {
      if (__DEV__) {
        console.warn(`[offlineStorage] Failed to read cache for key ${key}:`, err);
      }
      return null;
    }
  },

  /**
   * Remove a specific cached key for a user
   */
  async remove(userId: string, key: string): Promise<void> {
    if (!userId) return;
    try {
      const storageKey = buildKey(userId, key);
      memoryCache.delete(storageKey);
      lastWrittenFingerprint.delete(storageKey);
      await AsyncStorage.removeItem(storageKey);
    } catch (err) {
      if (__DEV__) {
        console.warn(`[offlineStorage] Failed to remove cache for key ${key}:`, err);
      }
    }
  },

  /**
   * Remove all cached keys for a user matching a cacheKey prefix, optionally excluding exact keys.
   */
  async removeByPrefix(userId: string, keyPrefix: string, excludeKeys: string[] = []): Promise<void> {
    if (!userId) return;
    try {
      const fullPrefix = `${CACHE_KEY_PREFIX}${userId}_${keyPrefix}`;
      const excludeFullKeys = new Set(excludeKeys.map((k) => buildKey(userId, k)));
      for (const k of Array.from(memoryCache.keys())) {
        if (k.startsWith(fullPrefix) && !excludeFullKeys.has(k)) {
          memoryCache.delete(k);
          lastWrittenFingerprint.delete(k);
        }
      }
      if (typeof AsyncStorage.getAllKeys === 'function') {
        const allKeys = await AsyncStorage.getAllKeys();
        const matching = allKeys.filter(
          (k) => k.startsWith(fullPrefix) && !excludeFullKeys.has(k),
        );
        if (matching.length > 0 && typeof AsyncStorage.multiRemove === 'function') {
          await AsyncStorage.multiRemove(matching);
        } else {
          await Promise.all(matching.map((k) => AsyncStorage.removeItem(k)));
        }
      }
    } catch (err) {
      if (__DEV__) {
        console.warn(`[offlineStorage] Failed to removeByPrefix ${keyPrefix}:`, err);
      }
    }
  },

  /**
   * Clear in-memory L1 cache (e.g. on logout or account switch).
   */
  clearMemory(): void {
    memoryCache.clear();
    lastWrittenFingerprint.clear();
  },

  /**
   * Purge all cached data associated with a specific user (e.g. upon user request or data reset)
   */
  async clearUser(userId: string): Promise<void> {
    if (!userId) return;
    try {
      const userPrefix = `${CACHE_KEY_PREFIX}${userId}_`;
      for (const k of Array.from(memoryCache.keys())) {
        if (k.startsWith(userPrefix)) {
          memoryCache.delete(k);
          lastWrittenFingerprint.delete(k);
        }
      }
      if (typeof AsyncStorage.getAllKeys === 'function') {
        const allKeys = await AsyncStorage.getAllKeys();
        const userKeys = allKeys.filter((k) => k.startsWith(userPrefix));
        if (userKeys.length > 0) {
          if (typeof AsyncStorage.multiRemove === 'function') {
            await AsyncStorage.multiRemove(userKeys);
          } else {
            await Promise.all(userKeys.map((k) => AsyncStorage.removeItem(k)));
          }
        }
      }
    } catch (err) {
      if (__DEV__) {
        console.warn(`[offlineStorage] Failed to clear user cache for ${userId}:`, err);
      }
    }
  },
};
