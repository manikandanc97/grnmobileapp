import AsyncStorage from '@react-native-async-storage/async-storage';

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

export function getQueueKey(userId: string): string {
  return `${QUEUE_KEY_PREFIX}${userId || 'anonymous'}`;
}

export function isValidQueuedOperation(op: unknown, expectedUserId: string): op is QueuedOperation {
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

export async function quarantineCorruptedQueueData(
  userId: string,
  rawPayload: string,
  reason: string,
): Promise<CorruptedQueueRecord | null> {
  const quarantinedKey = `${CORRUPTED_KEY_PREFIX}${userId}_${Date.now()}`;
  const detectedAt = new Date().toISOString();
  try {
    await AsyncStorage.setItem(
      quarantinedKey,
      JSON.stringify({
        owner_id: userId,
        detected_at: detectedAt,
        reason,
        raw: rawPayload,
      }),
    );
    return { detectedAt, reason, quarantinedKey };
  } catch (err) {
    if (__DEV__) {
      console.error('[offlineQueue] Failed to quarantine corrupted queue data:', err);
    }
    return null;
  }
}

export async function getQuarantinedQueueEntries(
  userId: string,
): Promise<{ key: string; data: unknown }[]> {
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
