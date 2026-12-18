import { supabase } from '@/lib/supabase';
import { networkStatus } from './networkStatus';
import { offlineQueue } from './offlineQueue';
import { dataSync } from '@/lib/dataSync';
import type { OperationErrorCategory, QueuedOperation } from './offlineQueue';
import { executeQueuedOperation, getSiteImagesSafe } from './offlineSyncExecutors';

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



function getAppStateSafe(): typeof import('react-native').AppState | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native')?.AppState ?? null;
  } catch {
    return null;
  }
}

class OfflineSyncEngine {
  private isSyncing = false;
  private listeners: Set<SyncStateListener> = new Set();
  private autoSyncBound = false;
  private autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private signedInSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private enqueueSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private retryBackoffTimer: ReturnType<typeof setTimeout> | null = null;
  private networkUnsubscribe: (() => void) | null = null;
  private queueUnsubscribe: (() => void) | null = null;
  private authSubscription: { unsubscribe: () => void } | null = null;
  private appStateSubscription: { remove: () => void } | null = null;
  private wasDisconnected = false;

  constructor() {
    this.setupAutoSync();
  }

  public subscribe(listener: SyncStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(isSyncing: boolean, count: number): void {
    this.listeners.forEach((listener) => {
      try {
        listener(isSyncing, count);
      } catch (err) {
        if (__DEV__) {
          console.error('[offlineSync] Listener error:', err);
        }
      }
    });
  }

  public getIsSyncing(): boolean {
    return this.isSyncing;
  }

  /**
   * Automatically attempts sync when network reconnects
   */
  private setupAutoSync(): void {
    if (this.autoSyncBound) return;
    this.autoSyncBound = true;

    this.networkUnsubscribe = networkStatus.subscribe((state) => {
      if (!state.isConnected || state.status === 'disconnected') {
        this.wasDisconnected = true;
        if (this.autoSyncTimer) {
          clearTimeout(this.autoSyncTimer);
          this.autoSyncTimer = null;
        }
        return;
      }

      if (state.isConnected && state.status === 'connected') {
        // Debounce slightly to ensure connection is steady and coalesce rapid reconnect events
        if (this.autoSyncTimer) {
          clearTimeout(this.autoSyncTimer);
        }
        this.autoSyncTimer = setTimeout(() => {
          this.autoSyncTimer = null;
          void this.handleReconnect();
        }, 1500);
      }
    });

    if (typeof supabase?.auth?.onAuthStateChange === 'function') {
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (
          (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') &&
          session?.user?.id
        ) {
          const targetUserId = session.user.id;
          const net = networkStatus.getNetworkState();
          if (net.isConnected && net.status !== 'disconnected') {
            // Schedule outside GoTrue's onAuthStateChange callback to prevent auth lock deadlocks (DEF-74-001)
            if (this.signedInSyncTimer) {
              clearTimeout(this.signedInSyncTimer);
            }
            this.signedInSyncTimer = setTimeout(() => {
              this.signedInSyncTimer = null;
              void this.syncPendingOperations(targetUserId);
            }, 0);
          }
        }
      });
      this.authSubscription = data?.subscription ?? null;
    }

    const appState = getAppStateSafe();
    if (typeof appState?.addEventListener === 'function') {
      this.appStateSubscription = appState.addEventListener('change', (nextState) => {
        if (nextState === 'active') {
          const net = networkStatus.getNetworkState();
          if (net.isConnected && net.status !== 'disconnected') {
            void this.syncPendingOperations();
          }
        }
      });
    }

    if (typeof offlineQueue?.subscribe === 'function') {
      this.queueUnsubscribe = offlineQueue.subscribe((eventUserId, pendingCount) => {
        if (!eventUserId || pendingCount <= 0 || this.isSyncing) return;
        const net = networkStatus.getNetworkState();
        if (!net.isConnected || net.status === 'disconnected') return;
        if (this.enqueueSyncTimer) {
          clearTimeout(this.enqueueSyncTimer);
        }
        this.enqueueSyncTimer = setTimeout(() => {
          this.enqueueSyncTimer = null;
          void this.syncPendingOperations(eventUserId);
        }, 300);
      });
    }
  }

  public disposeAutoSync(): void {
    if (this.autoSyncTimer) {
      clearTimeout(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
    if (this.signedInSyncTimer) {
      clearTimeout(this.signedInSyncTimer);
      this.signedInSyncTimer = null;
    }
    if (this.enqueueSyncTimer) {
      clearTimeout(this.enqueueSyncTimer);
      this.enqueueSyncTimer = null;
    }
    if (this.retryBackoffTimer) {
      clearTimeout(this.retryBackoffTimer);
      this.retryBackoffTimer = null;
    }
    if (this.networkUnsubscribe) {
      this.networkUnsubscribe();
      this.networkUnsubscribe = null;
    }
    if (this.queueUnsubscribe) {
      this.queueUnsubscribe();
      this.queueUnsubscribe = null;
    }
    if (this.authSubscription) {
      this.authSubscription.unsubscribe();
      this.authSubscription = null;
    }
    if (this.appStateSubscription) {
      this.appStateSubscription.remove();
      this.appStateSubscription = null;
    }
    this.autoSyncBound = false;
  }

  private scheduleRetryBackoff(userId: string, attempt: number): void {
    if (this.retryBackoffTimer) {
      clearTimeout(this.retryBackoffTimer);
    }
    const baseDelay = Math.min(60000, 2000 * Math.pow(2, Math.max(0, attempt)));
    const jitter = Math.floor(Math.random() * 1000);
    this.retryBackoffTimer = setTimeout(() => {
      this.retryBackoffTimer = null;
      const net = networkStatus.getNetworkState();
      if (net.isConnected && net.status !== 'disconnected') {
        void this.syncPendingOperations(userId);
      }
    }, baseDelay + jitter);
  }

  private async handleReconnect(): Promise<void> {
    const shouldRefreshAfterReconnect = this.wasDisconnected;
    const result = await this.syncPendingOperations();
    if (shouldRefreshAfterReconnect) {
      const net = networkStatus.getNetworkState();
      if (net.isConnected && net.status !== 'disconnected') {
        this.wasDisconnected = false;
        if (result.synced === 0) {
          dataSync.invalidate('dashboard');
          dataSync.invalidate('sites');
          dataSync.invalidate('materials');
          dataSync.invalidate('expenses');
          dataSync.invalidate('site_labor');
          dataSync.invalidate('site_cash');
        }
      }
    }
  }

  /**
   * Synchronize pending operations for the current authenticated user
   */
  public async syncPendingOperations(targetUserId?: string): Promise<SyncResult> {
    if (this.isSyncing) {
      return { synced: 0, failed: 0, remaining: 0 };
    }

    const net = networkStatus.getNetworkState();
    if (!net.isConnected || net.status === 'disconnected') {
      return { synced: 0, failed: 0, remaining: 0 };
    }

    this.isSyncing = true;
    let synced = 0;
    let failed = 0;
    let authExpired = false;
    let abortedReason: string | undefined;
    let resolvedUserId = '';

    try {
      // Authenticate session
      const { data: sessionData } = await supabase.auth.getSession();
      const currentUserId = sessionData.session?.user?.id;
      if (!currentUserId) {
        return { synced: 0, failed: 0, remaining: 0, authExpired: true, abortedReason: 'No active session' };
      }

      const userId = targetUserId || currentUserId;
      if (userId !== currentUserId) {
        if (__DEV__) {
          console.warn('[offlineSync] Aborted sync: target user does not match active session');
        }
        return { synced: 0, failed: 0, remaining: 0, abortedReason: 'Account mismatch' };
      }
      resolvedUserId = userId;

      // Recover any operations stuck in 'syncing' from an interrupted run
      await offlineQueue.recoverInterruptedSync?.(userId);

      const queue = await offlineQueue.getQueue(userId);
      const pendingOps = queue.filter((op) => op.status !== 'failed');
      if (pendingOps.length === 0) {
        return { synced: 0, failed: 0, remaining: 0 };
      }

      this.notify(true, pendingOps.length);

      // Dependency Ordering:
      // 1: sites (create/update)
      // 2: materials, expenses, site_labor, site_cash
      // 3: material_movements (after materials)
      // 4: sites (delete)
      // 5: notifications
      const opTypeOrder: Record<string, number> = { create: 1, update: 2, delete: 3 };
      const sortedOps = [...pendingOps].sort((a, b) => {
        const orderA = getOperationPriority(a);
        const orderB = getOperationPriority(b);
        if (orderA !== orderB) return orderA - orderB;
        const typeA = opTypeOrder[a.operation_type] || 2;
        const typeB = opTypeOrder[b.operation_type] || 2;
        if (typeA !== typeB) return typeA - typeB;
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      });

      const failedParentIds = new Set<string>();
      let scheduleTransientRetryAttempt: number | null = null;
      const supportsBatchMutations = typeof offlineQueue.applyBatchMutations === 'function';

      for (let batchStart = 0; batchStart < sortedOps.length; batchStart += SYNC_BATCH_SIZE) {
        const batch = sortedOps.slice(batchStart, batchStart + SYNC_BATCH_SIZE);
        const batchRemoveIds = new Set<string>();
        const batchUpdates = new Map<
          string,
          Partial<Pick<QueuedOperation, 'status' | 'retry_count' | 'last_error' | 'last_attempt_at' | 'error_category'>>
        >();

        // Verify active session once per batch (and still check owner_id per operation)
        const { data: liveSession } = await supabase.auth.getSession();
        const liveUserId = liveSession.session?.user?.id;
        if (!liveUserId) {
          authExpired = true;
          abortedReason = 'Session expired during sync';
          break;
        }
        if (liveUserId !== resolvedUserId) {
          abortedReason = 'Active account changed during sync';
          break;
        }

        for (const op of batch) {
          if (op.owner_id !== liveUserId) {
            abortedReason = 'Active account changed during sync';
            break;
          }

          // If dependent on a parent site/material that failed, skip for this run
          if (op.parent_id && failedParentIds.has(op.parent_id)) {
            continue;
          }

          if (!supportsBatchMutations) {
            await offlineQueue.update(userId, op.operation_id, {
              status: 'syncing',
              last_attempt_at: new Date().toISOString(),
            });
          }

          try {
            await executeQueuedOperation(op, userId);
            if (supportsBatchMutations) {
              batchRemoveIds.add(op.operation_id);
            } else {
              await offlineQueue.remove(userId, op.operation_id);
            }
            synced++;
          } catch (err: any) {
            const errMsg = err?.message || 'Synchronization failed';
            const errorCategory = classifySyncError(err);
            const attemptTime = new Date().toISOString();

            if (errorCategory === 'auth') {
              const patch = {
                status: 'pending' as const,
                last_error: errMsg,
                last_attempt_at: attemptTime,
                error_category: 'auth' as const,
              };
              if (supportsBatchMutations) {
                batchUpdates.set(op.operation_id, patch);
              } else {
                await offlineQueue.update(userId, op.operation_id, patch);
              }
              authExpired = true;
              abortedReason = errMsg;
              break;
            }

            if (errorCategory === 'permanent' || op.retry_count + 1 >= MAX_RETRIES) {
              const patch = {
                status: 'failed' as const,
                last_error: errMsg,
                last_attempt_at: attemptTime,
                error_category: errorCategory,
              };
              if (supportsBatchMutations) {
                batchUpdates.set(op.operation_id, patch);
              } else {
                await offlineQueue.update(userId, op.operation_id, patch);
              }
              failed++;
              if (op.entity_type === 'sites' || op.entity_type === 'materials') {
                failedParentIds.add(op.entity_id);
              }
            } else {
              // Transient network failure: keep as pending, increment retry count, schedule backoff
              const nextRetry = op.retry_count + 1;
              const patch = {
                status: 'pending' as const,
                retry_count: nextRetry,
                last_error: errMsg,
                last_attempt_at: attemptTime,
                error_category: 'transient' as const,
              };
              if (supportsBatchMutations) {
                batchUpdates.set(op.operation_id, patch);
              } else {
                await offlineQueue.update(userId, op.operation_id, patch);
              }
              scheduleTransientRetryAttempt =
                scheduleTransientRetryAttempt === null
                  ? nextRetry
                  : Math.min(scheduleTransientRetryAttempt, nextRetry);
              failed++;
            }
          }
        }

        if (supportsBatchMutations && (batchRemoveIds.size > 0 || batchUpdates.size > 0)) {
          await offlineQueue.applyBatchMutations(userId, batchRemoveIds, batchUpdates);
        }

        if (authExpired || abortedReason) {
          break;
        }

        // Yield briefly between batches to keep UI responsive on large queues
        if (batchStart + SYNC_BATCH_SIZE < sortedOps.length) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      }

      if (scheduleTransientRetryAttempt !== null && !authExpired) {
        this.scheduleRetryBackoff(userId, scheduleTransientRetryAttempt);
      }

      if (!authExpired && networkStatus.getNetworkState().isConnected) {
        await getSiteImagesSafe()?.flushPendingSiteImageDeletions(userId).catch(() => {});
      }

      // Notify dataSync subscribers if changes were made
      if (synced > 0) {
        dataSync.invalidate('dashboard');
        dataSync.invalidate('sites');
        dataSync.invalidate('materials');
        dataSync.invalidate('expenses');
        dataSync.invalidate('site_labor');
        dataSync.invalidate('site_cash');
        dataSync.invalidate('notifications');
      }
    } finally {
      this.isSyncing = false;
      if (resolvedUserId) {
        const remainingCount = await offlineQueue.getPendingCount(resolvedUserId);
        this.notify(false, remainingCount);
      }
    }

    return {
      synced,
      failed,
      remaining: resolvedUserId ? await offlineQueue.getPendingCount(resolvedUserId) : 0,
      ...(authExpired ? { authExpired } : {}),
      ...(abortedReason ? { abortedReason } : {}),
    };
  }

}

export const offlineSync = new OfflineSyncEngine();

