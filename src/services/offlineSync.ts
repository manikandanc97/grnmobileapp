import { supabase } from '@/lib/supabase';
import { networkStatus } from './networkStatus';
import { offlineQueue, OperationErrorCategory, QueuedOperation } from './offlineQueue';
import { dataSync } from '@/lib/dataSync';
import {
  transformMaterialRow,
  upsertMaterialInOfflineCaches,
  removeMaterialFromOfflineCaches,
} from './materials';
import { normalizeExpenseCategory, toLegacyExpenseCategory } from '@/lib/constants/expenses';
import type { SiteRow } from '@/types/database';

function getAppStateSafe(): typeof import('react-native').AppState | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native')?.AppState ?? null;
  } catch {
    return null;
  }
}

function getOfflineStorageSafe(): typeof import('./offlineStorage').offlineStorage | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('./offlineStorage').offlineStorage ?? null;
  } catch {
    return null;
  }
}

function getRequestCacheSafe(): typeof import('@/lib/requestCache') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@/lib/requestCache') ?? null;
  } catch {
    return null;
  }
}

function getFinanceSafe(): typeof import('@/lib/finance') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@/lib/finance') ?? null;
  } catch {
    return null;
  }
}

function getSiteImagesSafe(): typeof import('./siteImages') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('./siteImages') ?? null;
  } catch {
    return null;
  }
}

export interface SyncResult {
  synced: number;
  failed: number;
  remaining: number;
  authExpired?: boolean;
  abortedReason?: string;
}

type SyncStateListener = (isSyncing: boolean, pendingCount: number) => void;

const MAX_RETRIES = 5;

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

function getOperationPriority(op: QueuedOperation): number {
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

      for (const op of sortedOps) {
        // Re-verify active session before each operation to guard against account switch mid-sync
        const { data: liveSession } = await supabase.auth.getSession();
        const liveUserId = liveSession.session?.user?.id;
        if (!liveUserId) {
          authExpired = true;
          abortedReason = 'Session expired during sync';
          break;
        }
        if (liveUserId !== resolvedUserId || op.owner_id !== liveUserId) {
          abortedReason = 'Active account changed during sync';
          break;
        }

        // If dependent on a parent site/material that failed, skip for this run
        if (op.parent_id && failedParentIds.has(op.parent_id)) {
          continue;
        }

        await offlineQueue.update(userId, op.operation_id, {
          status: 'syncing',
          last_attempt_at: new Date().toISOString(),
        });

        try {
          await this.executeOperation(op, userId);
          await offlineQueue.remove(userId, op.operation_id);
          synced++;
        } catch (err: any) {
          const errMsg = err?.message || 'Synchronization failed';
          const errorCategory = classifySyncError(err);
          const attemptTime = new Date().toISOString();

          if (errorCategory === 'auth') {
            // Preserve pending record without incrementing retry_count or marking failed
            await offlineQueue.update(userId, op.operation_id, {
              status: 'pending',
              last_error: errMsg,
              last_attempt_at: attemptTime,
              error_category: 'auth',
            });
            authExpired = true;
            abortedReason = errMsg;
            break;
          }

          if (errorCategory === 'permanent' || op.retry_count + 1 >= MAX_RETRIES) {
            await offlineQueue.update(userId, op.operation_id, {
              status: 'failed',
              last_error: errMsg,
              last_attempt_at: attemptTime,
              error_category: errorCategory,
            });
            failed++;
            if (op.entity_type === 'sites' || op.entity_type === 'materials') {
              failedParentIds.add(op.entity_id);
            }
          } else {
            // Transient network failure: keep as pending, increment retry count, schedule backoff
            const nextRetry = op.retry_count + 1;
            await offlineQueue.update(userId, op.operation_id, {
              status: 'pending',
              retry_count: nextRetry,
              last_error: errMsg,
              last_attempt_at: attemptTime,
              error_category: 'transient',
            });
            scheduleTransientRetryAttempt =
              scheduleTransientRetryAttempt === null
                ? nextRetry
                : Math.min(scheduleTransientRetryAttempt, nextRetry);
            failed++;
          }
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

  private async reconcileSiteCache(userId: string, action: 'upsert' | 'delete', siteOrId: SiteRow | string): Promise<void> {
    try {
      const storage = getOfflineStorageSafe();
      const cache = getRequestCacheSafe();
      cache?.bumpMutationEpoch?.(userId, 'sites');
      if (!storage) return;
      if (action === 'delete' && typeof siteOrId === 'string') {
        await storage.remove(userId, `site_${siteOrId}`);
        const listCached = await storage.get<SiteRow[]>(userId, 'sites_list');
        if (listCached?.data) {
          await storage.set(userId, 'sites_list', listCached.data.filter((s) => s.id !== siteOrId));
        }
        await storage.remove(userId, `expenses_${siteOrId}`);
        await storage.remove(userId, `materials_${siteOrId}`);
        await storage.remove(userId, `cash_summary_${siteOrId}`);
        await storage.removeByPrefix?.(userId, `cash_tx_${siteOrId}_`);
        cache?.invalidateRequestCache?.('sites_', userId);
        cache?.invalidateRequestCache?.(`site_${siteOrId}`, userId);
        cache?.invalidateRequestCache?.('dashboard_', userId);
        return;
      }

      if (action === 'upsert' && typeof siteOrId === 'object') {
        await storage.set(userId, `site_${siteOrId.id}`, siteOrId);
        const listCached = await storage.get<SiteRow[]>(userId, 'sites_list');
        if (listCached?.data) {
          const exists = listCached.data.some((s) => s.id === siteOrId.id);
          const next = exists
            ? listCached.data.map((s) => (s.id === siteOrId.id ? siteOrId : s))
            : [siteOrId, ...listCached.data];
          await storage.set(userId, 'sites_list', next);
        }
        cache?.invalidateRequestCache?.('sites_', userId);
        cache?.invalidateRequestCache?.(`site_${siteOrId.id}`, userId);
        cache?.invalidateRequestCache?.('dashboard_', userId);
      }
    } catch {
      // Non-fatal cache reconciliation
    }
  }

  private async reconcileExpenseCache(userId: string, action: 'upsert' | 'delete', rowOrId: any, siteId?: string): Promise<void> {
    try {
      const storage = getOfflineStorageSafe();
      const cache = getRequestCacheSafe();
      cache?.bumpMutationEpoch?.(userId, 'expenses');
      if (!storage) return;
      if (action === 'delete') {
        const id = String(rowOrId);
        await storage.remove(userId, `expense_${id}`);
        const keys = ['expenses_all', ...(siteId ? [`expenses_${siteId}`] : [])];
        await Promise.all(
          keys.map(async (key) => {
            const cached = await storage.get<any[]>(userId, key);
            if (cached?.data) {
              await storage.set(userId, key, cached.data.filter((e) => e.id !== id));
            }
          }),
        );
      } else if (rowOrId?.id) {
        await storage.set(userId, `expense_${rowOrId.id}`, rowOrId);
        const keys = ['expenses_all', ...(rowOrId.site_id ? [`expenses_${rowOrId.site_id}`] : [])];
        await Promise.all(
          keys.map(async (key) => {
            const cached = await storage.get<any[]>(userId, key);
            const list = cached?.data ?? [];
            const exists = list.some((e) => e.id === rowOrId.id);
            const next = exists
              ? list.map((e) => (e.id === rowOrId.id ? { ...e, ...rowOrId } : e))
              : [rowOrId, ...list];
            await storage.set(userId, key, next);
          }),
        );
      }
      cache?.invalidateRequestCache?.('expenses_', userId);
      cache?.invalidateRequestCache?.('dashboard_', userId);
    } catch {
      // Non-fatal cache reconciliation
    }
  }

  private async reconcileCashCache(userId: string, action: 'upsert' | 'delete', rowOrId: any, siteId?: string): Promise<void> {
    try {
      const storage = getOfflineStorageSafe();
      const cache = getRequestCacheSafe();
      const finance = getFinanceSafe();
      cache?.bumpMutationEpoch?.(userId, 'site_cash');
      const resolvedSiteId = siteId || rowOrId?.site_id;
      if (!storage || !resolvedSiteId) return;

      const allKey = `cash_tx_${resolvedSiteId}_all_all_all`;
      const cached = await storage.get<any[]>(userId, allKey);
      let nextList = Array.isArray(cached?.data) ? [...cached.data] : [];

      if (action === 'delete') {
        nextList = nextList.filter((t) => t.id !== String(rowOrId));
      } else if (rowOrId?.id) {
        const exists = nextList.some((t) => t.id === rowOrId.id);
        nextList = exists
          ? nextList.map((t) => (t.id === rowOrId.id ? rowOrId : t))
          : [rowOrId, ...nextList];
      }

      await storage.set(userId, allKey, nextList);
      await storage.removeByPrefix?.(userId, `cash_tx_${resolvedSiteId}_`, [allKey]);

      let inwardPaise = 0;
      let outwardPaise = 0;
      const toP = finance?.toPaise ?? ((n: any) => Math.round((Number(n) || 0) * 100));
      const fromP = finance?.fromPaise ?? ((p: number) => Math.round(p) / 100);
      for (const row of nextList) {
        const amtPaise = toP(row.amount);
        if (row.transaction_type === 'INWARD') inwardPaise += amtPaise;
        else if (row.transaction_type === 'OUTWARD') outwardPaise += amtPaise;
      }
      await storage.set(userId, `cash_summary_${resolvedSiteId}`, {
        totalInward: fromP(inwardPaise),
        totalOutward: fromP(outwardPaise),
        cashOnHand: fromP(inwardPaise - outwardPaise),
      });
      cache?.invalidateRequestCache?.(`cash_tx_${resolvedSiteId}`, userId);
      cache?.invalidateRequestCache?.(`cash_summary_${resolvedSiteId}`, userId);
    } catch {
      // Non-fatal cache reconciliation
    }
  }

  /**
   * Execute an individual operation against Supabase idempotently
   */
  private async executeOperation(op: QueuedOperation, userId: string): Promise<void> {
    if (op.owner_id !== userId) {
      throw new Error('Cross-account offline sync blocked: operation owner does not match active session.');
    }
    const { entity_type, operation_type, entity_id, payload } = op;

    switch (entity_type) {
      case 'sites': {
        if (operation_type === 'create') {
          const insertPayload = {
            id: entity_id,
            owner_id: userId,
            ...payload,
          };
          const { data, error } = await supabase
            .from('sites')
            .upsert(insertPayload, { onConflict: 'id' })
            .select()
            .single();
          if (error) throw error;
          await this.reconcileSiteCache(userId, 'upsert', data);
          dataSync.notify({ entity: 'sites', action: 'create', payload: data });
        } else if (operation_type === 'update') {
          const { data, error } = await supabase
            .from('sites')
            .update({ ...payload, updated_at: new Date().toISOString() })
            .eq('id', entity_id)
            .eq('owner_id', userId)
            .select()
            .single();
          if (error) throw error;
          await this.reconcileSiteCache(userId, 'upsert', data);
          dataSync.notify({ entity: 'sites', action: 'update', payload: data });
        } else if (operation_type === 'delete') {
          const { error } = await supabase
            .from('sites')
            .update({ deleted_at: new Date().toISOString() })
            .eq('id', entity_id)
            .eq('owner_id', userId);
          if (error) throw error;
          await this.reconcileSiteCache(userId, 'delete', entity_id);
          dataSync.notify({ entity: 'sites', action: 'delete', payload: { id: entity_id } });
        }
        break;
      }

      case 'materials': {
        if (operation_type === 'create') {
          const insertPayload = {
            id: entity_id,
            owner_id: userId,
            ...payload,
          };
          const { data, error } = await supabase
            .from('materials')
            .upsert(insertPayload, { onConflict: 'id' })
            .select('*, sites(name)')
            .single();
          if (error) throw error;
          await upsertMaterialInOfflineCaches?.(userId, data);
          const created = transformMaterialRow(data);
          dataSync.notify({ entity: 'materials', action: 'create', payload: created });
        } else if (operation_type === 'update') {
          const { data, error } = await supabase
            .from('materials')
            .update({ ...payload, updated_at: new Date().toISOString() })
            .eq('id', entity_id)
            .eq('owner_id', userId)
            .select('*, sites(name)')
            .single();
          if (error) throw error;
          await upsertMaterialInOfflineCaches?.(userId, data);
          const updated = transformMaterialRow(data);
          dataSync.notify({ entity: 'materials', action: 'update', payload: updated });
        } else if (operation_type === 'delete') {
          const { error } = await supabase
            .from('materials')
            .update({ deleted_at: new Date().toISOString() })
            .eq('id', entity_id)
            .eq('owner_id', userId);
          if (error) throw error;
          await removeMaterialFromOfflineCaches?.(userId, entity_id, op.parent_id);
          dataSync.notify({ entity: 'materials', action: 'delete', payload: { id: entity_id } });
        }
        break;
      }

      case 'material_movements': {
        const rpcClient = supabase as unknown as {
          rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ error: { code?: string; message?: string } | null }>;
        };
        if (typeof rpcClient.rpc !== 'function') {
          throw new Error('Required database RPC record_material_movement_atomic is unavailable. Failing closed.');
        }

        const movementPayload = payload as {
          site_id: string;
          material_name: string;
          unit: string;
          movement_type: 'USAGE' | 'RETURN' | 'ADJUSTMENT';
          quantity: number;
          movement_date?: string;
          remarks?: string | null;
        };

        const { error: rpcError } = await rpcClient.rpc('record_material_movement_atomic', {
          p_site_id: movementPayload.site_id,
          p_material_name: movementPayload.material_name,
          p_unit: movementPayload.unit,
          p_movement_type: movementPayload.movement_type,
          p_quantity: movementPayload.quantity,
          p_movement_date: movementPayload.movement_date,
          p_remarks: movementPayload.remarks ?? null,
          p_idempotency_key: op.idempotency_key,
        });

        if (rpcError) {
          const errCode = String(rpcError.code || '');
          const errMsg = String(rpcError.message || '');
          const isMissingRpc =
            errCode === '42883' ||
            errCode === 'PGRST202' ||
            (errMsg.includes('Could not find the function') && errMsg.includes('record_material_movement_atomic')) ||
            (errMsg.includes('does not exist') && errMsg.includes('record_material_movement_atomic'));
          if (isMissingRpc) {
            throw new Error('Required database RPC record_material_movement_atomic is unavailable. Failing closed.');
          }
          throw rpcError;
        }

        const cache = getRequestCacheSafe();
        cache?.bumpMutationEpoch?.(userId, 'materials');
        cache?.invalidateRequestCache?.('materials_', userId);
        cache?.invalidateRequestCache?.('material_movements_', userId);
        cache?.invalidateRequestCache?.('dashboard_', userId);
        dataSync.notify({ entity: 'materials', action: 'invalidate' });
        break;
      }

      case 'expenses': {
        if (operation_type === 'create') {
          let insertPayload = {
            id: entity_id,
            owner_id: userId,
            ...payload,
            category: (payload as any)?.category === null ? null : normalizeExpenseCategory((payload as any)?.category),
          };
          let { data, error } = await supabase
            .from('expenses')
            .upsert(insertPayload, { onConflict: 'id' })
            .select('*, sites(name)')
            .single();

          if (error && (error.code === '23514' || error.message?.includes('expenses_category_check'))) {
            insertPayload = {
              ...insertPayload,
              category: toLegacyExpenseCategory(insertPayload.category),
            };
            const retryRes = await supabase
              .from('expenses')
              .upsert(insertPayload, { onConflict: 'id' })
              .select('*, sites(name)')
              .single();
            data = retryRes.data;
            error = retryRes.error;
          }

          if (error) throw error;
          await this.reconcileExpenseCache(userId, 'upsert', data);
          dataSync.notify({ entity: 'expenses', action: 'create', payload: data as any });
        } else if (operation_type === 'update') {
          let updatePayload = {
            ...payload,
            ...((payload as any)?.category === null
              ? { category: null }
              : (payload as any)?.category
                ? { category: normalizeExpenseCategory((payload as any).category) }
                : {}),
            updated_at: new Date().toISOString(),
          };
          let { data, error } = await supabase
            .from('expenses')
            .update(updatePayload)
            .eq('id', entity_id)
            .eq('owner_id', userId)
            .select('*, sites(name)')
            .single();

          if (error && (error.code === '23514' || error.message?.includes('expenses_category_check')) && (payload as any)?.category) {
            updatePayload = {
              ...updatePayload,
              category: toLegacyExpenseCategory((payload as any).category),
            };
            const retryRes = await supabase
              .from('expenses')
              .update(updatePayload)
              .eq('id', entity_id)
              .eq('owner_id', userId)
              .select('*, sites(name)')
              .single();
            data = retryRes.data;
            error = retryRes.error;
          }

          if (error) throw error;
          await this.reconcileExpenseCache(userId, 'upsert', data);
          dataSync.notify({ entity: 'expenses', action: 'update', payload: data as any });
        } else if (operation_type === 'delete') {
          const { error } = await supabase
            .from('expenses')
            .update({ deleted_at: new Date().toISOString() })
            .eq('id', entity_id)
            .eq('owner_id', userId);
          if (error) throw error;
          await this.reconcileExpenseCache(userId, 'delete', entity_id, op.parent_id);
          dataSync.notify({ entity: 'expenses', action: 'delete', payload: { id: entity_id } });
        }
        break;
      }

      case 'site_labor': {
        if (operation_type === 'delete') {
          const { error } = await supabase
            .from('site_labor_daily')
            .delete()
            .eq('id', entity_id)
            .eq('owner_id', userId);
          if (error) throw error;
          dataSync.notify({ entity: 'site_labor', action: 'delete', payload: { id: entity_id, ...payload } });
          break;
        }
        // Upsert by site_id + work_date
        const insertPayload = {
          owner_id: userId,
          ...payload,
        };
        const { data, error } = await supabase
          .from('site_labor_daily')
          .upsert(insertPayload, { onConflict: 'site_id,work_date' })
          .select()
          .single();
        if (error) throw error;
        dataSync.notify({ entity: 'site_labor', action: 'update', payload: data });
        break;
      }

      case 'site_salary_settings': {
        const upsertPayload = {
          ...payload,
          site_id: payload?.site_id || entity_id,
          owner_id: userId,
        };
        const { error } = await supabase
          .from('site_salary_settings')
          .upsert(upsertPayload, { onConflict: 'site_id' });
        if (error) throw error;
        break;
      }

      case 'weekly_labour_settlements': {
        const { data, error } = await supabase.rpc('record_weekly_labour_settlement', payload);
        if (error) throw error;
        if (data?.expense_id) {
          const { data: expRow } = await supabase
            .from('expenses')
            .select('*, sites(name)')
            .eq('id', data.expense_id)
            .maybeSingle();
          if (expRow) {
            dataSync.notify({ entity: 'expenses', action: 'create', payload: expRow as any });
          }
        }
        dataSync.notify({ entity: 'site_labor', action: 'update', payload: data });
        break;
      }

      case 'site_cash': {
        if (operation_type === 'create') {
          const insertPayload = {
            id: entity_id,
            ...payload,
            owner_id: userId,
          };
          let { data, error } = await supabase
            .from('site_cash_transactions')
            .insert(insertPayload)
            .select()
            .single();

          if (error?.code === '23505') {
            const { data: existing, error: fetchError } = await supabase
              .from('site_cash_transactions')
              .select('*')
              .eq('id', entity_id)
              .eq('owner_id', userId)
              .maybeSingle();
            if (fetchError) throw fetchError;
            if (!existing || existing.owner_id !== userId) {
              throw new Error('Cash transaction duplicate conflict: ownership verification failed.');
            }
            data = existing;
            error = null;
          }

          if (error) throw error;
          await this.reconcileCashCache(userId, 'upsert', data);
          dataSync.notify({ entity: 'site_cash', action: 'create', payload: data });
        } else if (operation_type === 'update') {
          const { data, error } = await supabase
            .from('site_cash_transactions')
            .update({ ...payload, updated_at: new Date().toISOString() })
            .eq('id', entity_id)
            .eq('owner_id', userId)
            .select()
            .single();
          if (error) throw error;
          await this.reconcileCashCache(userId, 'upsert', data);
          dataSync.notify({ entity: 'site_cash', action: 'update', payload: data });
        } else if (operation_type === 'delete') {
          const { error } = await supabase
            .from('site_cash_transactions')
            .delete()
            .eq('id', entity_id)
            .eq('owner_id', userId);
          if (error) throw error;
          await this.reconcileCashCache(userId, 'delete', entity_id, op.parent_id);
          dataSync.notify({ entity: 'site_cash', action: 'delete', payload: { id: entity_id } });
        }
        break;
      }

      case 'notifications': {
        if (operation_type === 'create') {
          const insertPayload = {
            id: entity_id,
            ...payload,
            user_id: userId,
          };
          (dataSync as any).markLocalNotification?.(entity_id);
          let { data, error } = await supabase
            .from('notifications')
            .insert(insertPayload)
            .select()
            .single();

          if (error?.code === '23505') {
            const { data: existing, error: fetchError } = await supabase
              .from('notifications')
              .select('*')
              .eq('id', entity_id)
              .eq('user_id', userId)
              .maybeSingle();

            if (fetchError) throw fetchError;
            if (
              !existing ||
              existing.user_id !== userId ||
              (insertPayload.title !== undefined && existing.title !== insertPayload.title) ||
              (insertPayload.type !== undefined && existing.type !== insertPayload.type)
            ) {
              throw new Error('Notification duplicate conflict: existing record does not match expected owner or identity.');
            }
            data = existing;
            error = null;
          }

          if (error || !data) throw error || new Error('Notification sync failed.');
          dataSync.notify({ entity: 'notifications', action: 'create', payload: data, suppressBanner: true });
        }
        break;
      }

      default:
        throw new Error(`Unsupported entity type: ${entity_type}`);
    }
  }
}

export const offlineSync = new OfflineSyncEngine();
