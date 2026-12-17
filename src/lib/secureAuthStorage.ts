import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const CHUNK_SIZE = 1800;

interface SecureStoreLike {
  getItemAsync: (key: string, options?: SecureStore.SecureStoreOptions) => Promise<string | null>;
  setItemAsync: (key: string, value: string, options?: SecureStore.SecureStoreOptions) => Promise<void>;
  deleteItemAsync: (key: string, options?: SecureStore.SecureStoreOptions) => Promise<void>;
}

interface AsyncStorageLike {
  getItem: (key: string) => Promise<string | null>;
  removeItem: (key: string) => Promise<void>;
}

interface ChunkMeta {
  v: 1;
  chunks: number;
  len: number;
}

function sanitizeKey(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/g, '_');
}

function metaKeyFor(safeKey: string): string {
  return `${safeKey}__meta`;
}

function chunkKeyFor(safeKey: string, index: number): string {
  return `${safeKey}__chunk_${index}`;
}

function parseMeta(raw: string | null): ChunkMeta | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ChunkMeta>;
    if (
      parsed &&
      parsed.v === 1 &&
      typeof parsed.chunks === 'number' &&
      Number.isInteger(parsed.chunks) &&
      parsed.chunks > 0 &&
      typeof parsed.len === 'number' &&
      Number.isInteger(parsed.len) &&
      parsed.len >= 0
    ) {
      return parsed as ChunkMeta;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Creates a chunked Expo SecureStore adapter for Supabase Auth with safe,
 * idempotent migration from legacy AsyncStorage.
 * Never falls back to writing tokens into AsyncStorage.
 */
export function createSecureAuthStorage(deps?: {
  secureStore?: SecureStoreLike;
  asyncStorage?: AsyncStorageLike;
}) {
  const secureStore = deps?.secureStore ?? SecureStore;
  const asyncStorage = deps?.asyncStorage ?? AsyncStorage;
  const secureOptions: SecureStore.SecureStoreOptions = {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  };
  const cleanedLegacyKeys = new Set<string>();

  async function readSecureValue(key: string): Promise<string | null> {
    const safeKey = sanitizeKey(key);
    const meta = parseMeta(await secureStore.getItemAsync(metaKeyFor(safeKey), secureOptions));
    if (!meta) return null;

    const parts = await Promise.all(
      Array.from({ length: meta.chunks }, (_, i) =>
        secureStore.getItemAsync(chunkKeyFor(safeKey, i), secureOptions),
      ),
    );
    if (parts.some((part) => part === null)) {
      return null;
    }

    const assembled = (parts as string[]).join('');
    if (assembled.length !== meta.len) {
      return null;
    }
    return assembled;
  }

  async function writeSecureValue(key: string, value: string): Promise<void> {
    const safeKey = sanitizeKey(key);
    const prevMeta = parseMeta(await secureStore.getItemAsync(metaKeyFor(safeKey), secureOptions));

    const chunkCount = Math.max(1, Math.ceil(value.length / CHUNK_SIZE));
    for (let i = 0; i < chunkCount; i += 1) {
      const slice = value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      await secureStore.setItemAsync(chunkKeyFor(safeKey, i), slice, secureOptions);
    }

    const nextMeta: ChunkMeta = { v: 1, chunks: chunkCount, len: value.length };
    await secureStore.setItemAsync(metaKeyFor(safeKey), JSON.stringify(nextMeta), secureOptions);

    // Verify full round-trip persistence before cleaning up stale chunks or legacy storage
    const verified = await readSecureValue(key);
    if (verified !== value) {
      throw new Error('SecureStore verification failed after write.');
    }

    if (prevMeta && prevMeta.chunks > chunkCount) {
      for (let i = chunkCount; i < prevMeta.chunks; i += 1) {
        await secureStore.deleteItemAsync(chunkKeyFor(safeKey, i), secureOptions).catch(() => {});
      }
    }
  }

  async function deleteSecureValue(key: string): Promise<void> {
    const safeKey = sanitizeKey(key);
    const prevMeta = parseMeta(await secureStore.getItemAsync(metaKeyFor(safeKey), secureOptions));
    const maxChunks = prevMeta ? prevMeta.chunks : 0;

    await secureStore.deleteItemAsync(metaKeyFor(safeKey), secureOptions).catch(() => {});
    for (let i = 0; i < maxChunks; i += 1) {
      await secureStore.deleteItemAsync(chunkKeyFor(safeKey, i), secureOptions).catch(() => {});
    }
  }

  return {
    async getItem(key: string): Promise<string | null> {
      try {
        const secureValue = await readSecureValue(key);
        if (secureValue !== null) {
          // Best-effort cleanup once per key if an earlier migration was interrupted right before removal
          if (!cleanedLegacyKeys.has(key)) {
            cleanedLegacyKeys.add(key);
            await asyncStorage.removeItem(key).catch(() => {});
          }
          return secureValue;
        }
      } catch {
        // Fall through to check legacy AsyncStorage for one-time migration
      }

      let legacyValue: string | null = null;
      try {
        legacyValue = await asyncStorage.getItem(key);
      } catch {
        return null;
      }

      if (legacyValue === null) {
        return null;
      }

      // Migrate legacy session to SecureStore and verify before removing legacy copy
      try {
        await writeSecureValue(key, legacyValue);
        await asyncStorage.removeItem(key).catch(() => {});
      } catch {
        // Keep legacyValue intact for idempotent retry on next startup/read
      }

      return legacyValue;
    },

    async setItem(key: string, value: string): Promise<void> {
      await writeSecureValue(key, value);
      await asyncStorage.removeItem(key).catch(() => {});
    },

    async removeItem(key: string): Promise<void> {
      await deleteSecureValue(key);
      await asyncStorage.removeItem(key).catch(() => {});
    },
  };
}

export const secureAuthStorage = createSecureAuthStorage();
