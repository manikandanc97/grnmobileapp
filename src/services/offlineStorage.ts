import AsyncStorage from '@react-native-async-storage/async-storage';

export interface CachedRecord<T> {
  data: T;
  cachedAt: string; // ISO string
  ownerId: string;
}

const CACHE_KEY_PREFIX = '@grn_cache_';
const memoryCache = new Map<string, CachedRecord<unknown>>();

/**
 * Returns a secure, account-isolated storage key
 */
function buildKey(userId: string, cacheKey: string): string {
  const safeUserId = userId && userId.trim() ? userId.trim() : 'anonymous';
  return `${CACHE_KEY_PREFIX}${safeUserId}_${cacheKey}`;
}

export const offlineStorage = {
  /**
   * Save data into durable local storage partitioned by user ID
   */
  async set<T>(userId: string, key: string, data: T): Promise<void> {
    try {
      const record: CachedRecord<T> = {
        data,
        cachedAt: new Date().toISOString(),
        ownerId: userId,
      };
      const storageKey = buildKey(userId, key);
      memoryCache.set(storageKey, record);
      await AsyncStorage.setItem(storageKey, JSON.stringify(record));
    } catch (err) {
      if (__DEV__) {
        console.warn(`[offlineStorage] Failed to set cache for key ${key}:`, err);
      }
    }
  },

  /**
   * Synchronous L1 memory cache lookup with strict account boundary check.
   */
  getMemory<T>(userId: string, key: string): CachedRecord<T> | null {
    if (!userId) return null;
    const storageKey = buildKey(userId, key);
    const mem = memoryCache.get(storageKey) as CachedRecord<T> | undefined;
    if (!mem) return null;
    if (mem.ownerId !== userId) {
      memoryCache.delete(storageKey);
      return null;
    }
    return mem;
  },

  /**
   * Retrieve cached data. Returns null if not found, invalid, or belonging to another user.
   */
  async get<T>(userId: string, key: string): Promise<CachedRecord<T> | null> {
    try {
      const storageKey = buildKey(userId, key);
      const mem = memoryCache.get(storageKey) as CachedRecord<T> | undefined;
      if (mem) {
        if (mem.ownerId !== userId) {
          memoryCache.delete(storageKey);
          return null;
        }
        return mem;
      }

      const raw = await AsyncStorage.getItem(storageKey);
      if (!raw) return null;

      const record = JSON.parse(raw) as CachedRecord<T>;
      // Strict account boundary check
      if (record.ownerId !== userId) {
        if (__DEV__) {
          console.warn(`[offlineStorage] Cross-account access blocked for key ${key}`);
        }
        return null;
      }

      memoryCache.set(storageKey, record);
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
    try {
      const storageKey = buildKey(userId, key);
      memoryCache.delete(storageKey);
      await AsyncStorage.removeItem(storageKey);
    } catch (err) {
      if (__DEV__) {
        console.warn(`[offlineStorage] Failed to remove cache for key ${key}:`, err);
      }
    }
  },

  /**
   * Clear in-memory L1 cache (e.g. on logout or account switch).
   */
  clearMemory(): void {
    memoryCache.clear();
  },

  /**
   * Purge all cached data associated with a specific user (e.g. upon user request or data reset)
   */
  async clearUser(userId: string): Promise<void> {
    try {
      const userPrefix = `${CACHE_KEY_PREFIX}${userId}_`;
      for (const k of memoryCache.keys()) {
        if (k.startsWith(userPrefix)) {
          memoryCache.delete(k);
        }
      }
      const allKeys = await AsyncStorage.getAllKeys();
      const userKeys = allKeys.filter((k) => k.startsWith(userPrefix));
      if (userKeys.length > 0) {
        await AsyncStorage.multiRemove(userKeys);
      }
    } catch (err) {
      if (__DEV__) {
        console.warn(`[offlineStorage] Failed to clear user cache for ${userId}:`, err);
      }
    }
  },
};
