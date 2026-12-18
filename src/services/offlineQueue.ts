import AsyncStorage from '@react-native-async-storage/async-storage';
import { decryptLocalPayload, encryptLocalPayload } from '@/lib/localCipher';

export type EntityType =
  | 'sites'
  | 'materials'
  | 'material_movements'
  | 'expenses'
  | 'site_labor'
  | 'site_cash'
  | 'notifications'
  | 'site_salary_settings'
  | 'weekly_labour_settlements';
export type OperationType = 'create' | 'update' | 'delete';
export type OperationStatus = 'pending' | 'syncing' | 'failed';

export type OperationErrorCategory = 'transient' | 'auth' | 'permanent';

export interface QueuedOperation {
  operation_id: string;
  owner_id: string;
  entity_type: EntityType;
  entity_id: string;
  operation_type: OperationType;
  payload: any;
  created_at: string;
  status: OperationStatus;
  retry_count: number;
  last_error?: string | null;
  last_attempt_at?: string | null;
  error_category?: OperationErrorCategory | null;
  idempotency_key: string;
  parent_id?: string;
}

export interface CorruptedQueueRecord {
  detectedAt: string;
  reason: string;
  quarantinedKey: string;
}

function formatUuidV4(bytes: Uint8Array): string {
  const copy = new Uint8Array(bytes);
  copy[6] = (copy[6] & 0x0f) | 0x40;
  copy[8] = (copy[8] & 0x3f) | 0x80;
  const hex = Array.from(copy, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expoCrypto = require('expo-crypto') as {
      randomUUID?: () => string;
      getRandomBytes?: (byteCount: number) => Uint8Array;
    };
    if (typeof expoCrypto.randomUUID === 'function') {
      return expoCrypto.randomUUID();
    }
    if (typeof expoCrypto.getRandomBytes === 'function') {
      return formatUuidV4(expoCrypto.getRandomBytes(16));
    }
  } catch {
    // Fall through to Web Crypto getRandomValues
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return formatUuidV4(bytes);
  }
  throw new Error('Cryptographically secure random generator is unavailable for UUID generation.');
}

const QUEUE_KEY_PREFIX = '@grn_queue_';
const CORRUPTED_KEY_PREFIX = '@grn_queue_corrupted_';

const VALID_ENTITY_TYPES = new Set<string>([
  'sites',
  'materials',
  'material_movements',
  'expenses',
  'site_labor',
  'site_cash',
  'notifications',
  'site_salary_settings',
  'weekly_labour_settlements',
]);
const VALID_OP_TYPES = new Set<string>(['create', 'update', 'delete']);
const VALID_STATUSES = new Set<string>(['pending', 'syncing', 'failed']);

function getQueueKey(userId: string): string {
  return `${QUEUE_KEY_PREFIX}${userId || 'anonymous'}`;
}

function isValidQueuedOperation(op: unknown, expectedUserId: string): op is QueuedOperation {
  if (!op || typeof op !== 'object') return false;
  const candidate = op as Partial<QueuedOperation>;
  return (
    typeof candidate.operation_id === 'string' &&
    candidate.operation_id.length > 0 &&
    typeof candidate.owner_id === 'string' &&
    candidate.owner_id === expectedUserId &&
    typeof candidate.entity_type === 'string' &&
    VALID_ENTITY_TYPES.has(candidate.entity_type) &&
    typeof candidate.entity_id === 'string' &&
    candidate.entity_id.length > 0 &&
    typeof candidate.operation_type === 'string' &&
    VALID_OP_TYPES.has(candidate.operation_type) &&
    typeof candidate.idempotency_key === 'string' &&
    candidate.idempotency_key.length > 0 &&
    typeof candidate.status === 'string' &&
    VALID_STATUSES.has(candidate.status) &&
    typeof candidate.retry_count === 'number' &&
    Number.isFinite(candidate.retry_count)
  );
}

type QueueChangeListener = (userId: string, count: number) => void;

class OfflineQueueService {
  private listeners: Set<QueueChangeListener> = new Set();
  private recentEnqueuedEntityIds: Map<string, number> = new Map();

  private recordEnqueuedEntity(entityId: string) {
    if (!entityId) return;
    const now = Date.now();
    if (this.recentEnqueuedEntityIds.size >= 100) {
      const oldestKey = this.recentEnqueuedEntityIds.keys().next().value;
      if (oldestKey) this.recentEnqueuedEntityIds.delete(oldestKey);
    }
    this.recentEnqueuedEntityIds.set(entityId, now);
  }

  /**
   * Returns true if the given entityId was just enqueued to the offline queue
   * (either because the device was offline or because a mid-flight network error
   * triggered offline fallback), then consumes the marker.
   */
  public consumeEnqueuedOffline(entityId: string): boolean {
    if (!entityId) return false;
    const ts = this.recentEnqueuedEntityIds.get(entityId);
    if (ts === undefined) return false;
    this.recentEnqueuedEntityIds.delete(entityId);
    return Date.now() - ts < 15000;
  }
  private corruptionInfo: Map<string, CorruptedQueueRecord> = new Map();
  private userLocks: Map<string, Promise<void>> = new Map();
  private decryptedQueueCache: Map<string, { raw: string; ops: QueuedOperation[] }> = new Map();

  private withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const key = userId || 'anonymous';
    const prev = this.userLocks.get(key) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.userLocks.set(key, tail);
    return run;
  }

  public subscribe(listener: QueueChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(userId: string, count: number): void {
    this.listeners.forEach((listener) => {
      try {
        listener(userId, count);
      } catch (err) {
        if (__DEV__) {
          console.error('[offlineQueue] Listener error:', err);
        }
      }
    });
  }

  public getCorruptionInfo(userId: string): CorruptedQueueRecord | null {
    return this.corruptionInfo.get(userId) ?? null;
  }

  public clearCorruptionInfo(userId: string): void {
    this.corruptionInfo.delete(userId);
  }

  private async quarantineCorruptedData(userId: string, rawPayload: string, reason: string): Promise<void> {
    const quarantinedKey = `${CORRUPTED_KEY_PREFIX}${userId}_${Date.now()}`;
    try {
      await AsyncStorage.setItem(
        quarantinedKey,
        JSON.stringify({
          owner_id: userId,
          detected_at: new Date().toISOString(),
          reason,
          raw: rawPayload,
        }),
      );
      this.corruptionInfo.set(userId, {
        detectedAt: new Date().toISOString(),
        reason,
        quarantinedKey,
      });
    } catch (err) {
      if (__DEV__) {
        console.error('[offlineQueue] Failed to quarantine corrupted queue data:', err);
      }
    }
  }

  /**
   * Retrieve all quarantined corrupted queue records for a user.
   */
  public async getQuarantinedEntries(userId: string): Promise<{ key: string; data: unknown }[]> {
    if (!userId || typeof AsyncStorage.getAllKeys !== 'function') return [];
    const prefix = `${CORRUPTED_KEY_PREFIX}${userId}_`;
    try {
      const allKeys = await AsyncStorage.getAllKeys();
      const matching = allKeys.filter((k) => k.startsWith(prefix));
      const results: { key: string; data: unknown }[] = [];
      for (const key of matching) {
        const raw = await AsyncStorage.getItem(key);
        if (raw) {
          try {
            results.push({ key, data: JSON.parse(raw) });
          } catch {
            results.push({ key, data: raw });
          }
        }
      }
      return results;
    } catch {
      return [];
    }
  }

  /**
   * Get all queued operations for a user.
   * Transparently migrates legacy plaintext queues and quarantines corrupted data
   * rather than silently discarding it.
   */
  public async getQueue(userId: string): Promise<QueuedOperation[]> {
    if (!userId) return [];
    const queueKey = getQueueKey(userId);
    let raw: string | null = null;
    try {
      raw = await AsyncStorage.getItem(queueKey);
      if (!raw) {
        this.decryptedQueueCache.delete(userId);
        return [];
      }

      const cached = this.decryptedQueueCache.get(userId);
      if (cached && cached.raw === raw) {
        return cached.ops.map((op) => ({ ...op }));
      }

      const { plaintext, wasLegacy } = await decryptLocalPayload(raw, userId);
      const parsed: unknown = JSON.parse(plaintext);
      if (!Array.isArray(parsed)) {
        await this.quarantineCorruptedData(userId, raw, 'Queue payload is not an array');
        return [];
      }

      const validOps: QueuedOperation[] = [];
      const invalidOps: unknown[] = [];

      for (const item of parsed) {
        if (isValidQueuedOperation(item, userId)) {
          validOps.push(item);
        } else {
          // Only quarantine items belonging to this user or malformed entries
          // (cross-account entries are simply excluded without leaking)
          const maybeOwner = (item as { owner_id?: string } | null)?.owner_id;
          if (!maybeOwner || maybeOwner === userId) {
            invalidOps.push(item);
          }
        }
      }

      if (invalidOps.length > 0) {
        await this.quarantineCorruptedData(
          userId,
          JSON.stringify(invalidOps),
          `Quarantined ${invalidOps.length} malformed queue item(s)`,
        );
        await this.saveQueue(userId, validOps);
      } else if (wasLegacy) {
        try {
          await this.saveQueue(userId, validOps);
        } catch {
          // Preserve original legacy queueKey in AsyncStorage for safe retry
        }
      }

      if (invalidOps.length === 0 && !wasLegacy) {
        this.decryptedQueueCache.set(userId, {
          raw,
          ops: validOps.map((op) => ({ ...op })),
        });
      }

      return validOps;
    } catch (err: any) {
      this.decryptedQueueCache.delete(userId);
      const reason = err?.message || 'Corrupted queue payload';
      if (__DEV__) {
        console.warn(`[offlineQueue] Corrupted queue detected for ${userId}:`, reason);
      }
      if (raw !== null) {
        await this.quarantineCorruptedData(userId, raw, reason);
      }
      return [];
    }
  }

  /**
   * Save the entire queue for a user using encrypted local storage.
   */
  private async saveQueue(userId: string, queue: QueuedOperation[]): Promise<void> {
    if (!userId) return;
    try {
      const encrypted = await encryptLocalPayload(JSON.stringify(queue), userId);
      await AsyncStorage.setItem(getQueueKey(userId), encrypted);
      this.decryptedQueueCache.set(userId, {
        raw: encrypted,
        ops: queue.map((op) => ({ ...op })),
      });
      const pendingCount = queue.filter((q) => q.status !== 'failed').length;
      this.notify(userId, pendingCount);
    } catch (err) {
      this.decryptedQueueCache.delete(userId);
      if (__DEV__) {
        console.warn(`[offlineQueue] Failed to save queue for ${userId}:`, err);
      }
    }
  }

  /**
   * Enqueue a new operation with stable idempotency key and duplicate prevention.
   */
  public async enqueue(
    params: Omit<
      QueuedOperation,
      'operation_id' | 'created_at' | 'status' | 'retry_count' | 'idempotency_key'
    > & { idempotency_key?: string }
  ): Promise<QueuedOperation> {
    return this.withUserLock(params.owner_id, async () => {
      const queue = await this.getQueue(params.owner_id);

      const idempotencyKey = params.idempotency_key?.trim() || generateUUID();

      // Deduplication check: if identical idempotency_key exists (any status) or identical pending/syncing op exists
      const existing = queue.find(
        (op) =>
          op.idempotency_key === idempotencyKey ||
          (op.entity_id === params.entity_id &&
            op.entity_type === params.entity_type &&
            op.operation_type === params.operation_type &&
            (op.status === 'pending' || op.status === 'syncing')),
      );
      if (existing) {
        this.recordEnqueuedEntity(params.entity_id);
        return existing;
      }

      const newOp: QueuedOperation = {
        operation_id: generateUUID(),
        owner_id: params.owner_id,
        entity_type: params.entity_type,
        entity_id: params.entity_id,
        operation_type: params.operation_type,
        payload: params.payload,
        parent_id: params.parent_id,
        created_at: new Date().toISOString(),
        status: 'pending',
        retry_count: 0,
        last_error: null,
        idempotency_key: idempotencyKey,
      };

      queue.push(newOp);
      await this.saveQueue(params.owner_id, queue);
      this.recordEnqueuedEntity(params.entity_id);
      return newOp;
    });
  }

  /**
   * Reset any operations stuck in 'syncing' state after an interrupted sync/restart
   * back to 'pending' while preserving their idempotency_key and retry_count.
   */
  public async recoverInterruptedSync(userId: string): Promise<number> {
    if (!userId) return 0;
    return this.withUserLock(userId, async () => {
      const queue = await this.getQueue(userId);
      let recovered = 0;
      const updated = queue.map((op) => {
        if (op.status === 'syncing') {
          recovered += 1;
          return { ...op, status: 'pending' as OperationStatus };
        }
        return op;
      });
      if (recovered > 0) {
        await this.saveQueue(userId, updated);
      }
      return recovered;
    });
  }

  /**
   * Update fields of a queued operation (preserving idempotency_key).
   */
  public async update(
    userId: string,
    operationId: string,
    updates: Partial<Pick<QueuedOperation, 'status' | 'retry_count' | 'last_error' | 'last_attempt_at' | 'error_category'>>
  ): Promise<void> {
    return this.withUserLock(userId, async () => {
      const queue = await this.getQueue(userId);
      const index = queue.findIndex((op) => op.operation_id === operationId);
      if (index === -1) return;

      queue[index] = {
        ...queue[index],
        ...updates,
        idempotency_key: queue[index].idempotency_key,
      };
      await this.saveQueue(userId, queue);
    });
  }

  /**
   * Remove an operation after successful sync or manual dismissal
   */
  public async remove(userId: string, operationId: string): Promise<void> {
    return this.withUserLock(userId, async () => {
      const queue = await this.getQueue(userId);
      const updated = queue.filter((op) => op.operation_id !== operationId);
      await this.saveQueue(userId, updated);
    });
  }

  /**
   * Apply a batch of removals and status updates in a single serialization/encryption cycle.
   */
  public async applyBatchMutations(
    userId: string,
    removeIds: ReadonlySet<string>,
    updatesById: ReadonlyMap<
      string,
      Partial<Pick<QueuedOperation, 'status' | 'retry_count' | 'last_error' | 'last_attempt_at' | 'error_category'>>
    >,
  ): Promise<void> {
    if (!userId || (removeIds.size === 0 && updatesById.size === 0)) return;
    return this.withUserLock(userId, async () => {
      const queue = await this.getQueue(userId);
      const next: QueuedOperation[] = [];
      let changed = false;

      for (const op of queue) {
        if (removeIds.has(op.operation_id)) {
          changed = true;
          continue;
        }
        const patch = updatesById.get(op.operation_id);
        if (patch) {
          changed = true;
          next.push({
            ...op,
            ...patch,
            idempotency_key: op.idempotency_key,
          });
        } else {
          next.push(op);
        }
      }

      if (changed) {
        await this.saveQueue(userId, next);
      }
    });
  }

  /**
   * Retry a failed operation by resetting its status to 'pending' (preserving idempotency_key).
   */
  public async retryFailedOperation(userId: string, operationId: string): Promise<void> {
    await this.update(userId, operationId, {
      status: 'pending',
      retry_count: 0,
      last_error: null,
      error_category: null,
    });
  }

  /**
   * Get all failed operations for a user.
   */
  public async getFailedOperations(userId: string): Promise<QueuedOperation[]> {
    if (!userId) return [];
    const queue = await this.getQueue(userId);
    return queue.filter((op) => op.status === 'failed');
  }

  /**
   * Get IDs of entities with a pending/syncing delete operation (prevents deleted items reappearing on refresh).
   */
  public async getPendingDeleteIds(userId: string, entityType: EntityType): Promise<Set<string>> {
    if (!userId) return new Set();
    const queue = await this.getQueue(userId);
    return new Set(
      queue
        .filter((op) => op.entity_type === entityType && op.operation_type === 'delete')
        .map((op) => op.entity_id),
    );
  }

  /**
   * Check whether an entity has an unsynced local 'create' in the queue.
   */
  public async hasPendingCreate(userId: string, entityType: EntityType, entityId: string): Promise<boolean> {
    if (!userId) return false;
    const queue = await this.getQueue(userId);
    return queue.some(
      (op) =>
        op.entity_type === entityType &&
        op.entity_id === entityId &&
        op.operation_type === 'create',
    );
  }

  /**
   * Cancel unsynced local-only operations for a site (and its children) when deleted offline before creation synced.
   */
  public async cancelUnsyncedEntity(userId: string, entityType: EntityType, entityId: string): Promise<boolean> {
    if (!userId) return false;
    return this.withUserLock(userId, async () => {
      const queue = await this.getQueue(userId);
      const hasCreate = queue.some(
        (op) => op.entity_type === entityType && op.entity_id === entityId && op.operation_type === 'create',
      );
      if (!hasCreate) return false;

      const updated = queue.filter((op) => {
        if (op.entity_type === entityType && op.entity_id === entityId) return false;
        if (entityType === 'sites' && op.parent_id === entityId) return false;
        return true;
      });
      await this.saveQueue(userId, updated);
      return true;
    });
  }

  /**
   * Get pending count for a user (status === 'pending' || 'syncing')
   */
  public async getPendingCount(userId: string): Promise<number> {
    if (!userId) return 0;
    const queue = await this.getQueue(userId);
    return queue.filter((op) => op.status === 'pending' || op.status === 'syncing').length;
  }

  /**
   * Get failed count for a user
   */
  public async getFailedCount(userId: string): Promise<number> {
    if (!userId) return 0;
    const queue = await this.getQueue(userId);
    return queue.filter((op) => op.status === 'failed').length;
  }

  /**
   * Clear all queued operations for a user
   */
  public async clearQueue(userId: string): Promise<void> {
    if (!userId) return;
    try {
      this.decryptedQueueCache.delete(userId);
      await AsyncStorage.removeItem(getQueueKey(userId));
      this.notify(userId, 0);
    } catch {}
  }
}

export const offlineQueue = new OfflineQueueService();
