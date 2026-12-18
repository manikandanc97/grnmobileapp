import type { OperationErrorCategory, QueuedOperation } from './offlineQueue';

export interface SyncResult {
  synced: number;
  failed: number;
  remaining: number;
  authExpired?: boolean;
  abortedReason?: string;
}

export type SyncStateListener = (isSyncing: boolean, pendingCount: number) => void;

export const MAX_RETRIES = 5;
export const SYNC_BATCH_SIZE = 10;

export function isAuthExpiredError(err: any): boolean {
  if (!err) return false;
  const status = Number(err?.status || err?.code || 0);
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    status === 401 ||
    code === 'PGRST301' ||
    msg.includes('jwt expired') ||
    msg.includes('invalid jwt') ||
    msg.includes('authsessionmissing') ||
    msg.includes('session_not_found') ||
    msg.includes('refresh_token_not_found') ||
    msg.includes('not authenticated')
  );
}

export function isPermanentSyncError(err: any): boolean {
  if (!err) return false;
  const code = String(err?.code || '');
  const status = Number(err?.status || 0);
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '23503' ||
    code === '23502' ||
    code === '23514' ||
    code === '42501' ||
    code === '22P02' ||
    code === 'P0001' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST116' ||
    status === 400 ||
    status === 403 ||
    status === 404 ||
    status === 406 ||
    status === 422 ||
    msg.includes('violates foreign key') ||
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('not-null constraint') ||
    msg.includes('invalid input') ||
    msg.includes('insufficient stock') ||
    msg.includes('insufficient_stock') ||
    msg.includes('required database rpc') ||
    msg.includes('ownership verification failed') ||
    msg.includes('cross-account offline sync blocked') ||
    msg.includes('unsupported entity type') ||
    msg.includes('duplicate_settlement') ||
    msg.includes('settled_week_locked') ||
    msg.includes('0 rows')
  );
}

export function classifySyncError(err: any): OperationErrorCategory {
  if (isAuthExpiredError(err)) return 'auth';
  if (isPermanentSyncError(err)) return 'permanent';
  return 'transient';
}

export function getOperationPriority(op: QueuedOperation): number {
  if (op.entity_type === 'sites') {
    return op.operation_type === 'delete' ? 4 : 1;
  }
  if (
    op.entity_type === 'materials' ||
    op.entity_type === 'expenses' ||
    op.entity_type === 'site_labor' ||
    op.entity_type === 'site_cash' ||
    op.entity_type === 'site_salary_settings' ||
    op.entity_type === 'weekly_labour_settlements'
  ) {
    return 2;
  }
  if (op.entity_type === 'material_movements') {
    return 3;
  }
  return 5;
}

export function sortQueuedOperationsForSync(pendingOps: QueuedOperation[]): QueuedOperation[] {
  const opTypeOrder: Record<string, number> = { create: 1, update: 2, delete: 3 };
  return [...pendingOps].sort((a, b) => {
    const orderA = getOperationPriority(a);
    const orderB = getOperationPriority(b);
    if (orderA !== orderB) return orderA - orderB;
    const typeA = opTypeOrder[a.operation_type] || 2;
    const typeB = opTypeOrder[b.operation_type] || 2;
    if (typeA !== typeB) return typeA - typeB;
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  });
}
