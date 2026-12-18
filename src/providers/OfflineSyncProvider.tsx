import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { offlineSync, SyncResult } from '@/services/offlineSync';
import { CorruptedQueueRecord, offlineQueue, QueuedOperation } from '@/services/offlineQueue';
import { onStartupContentReady } from '@/lib/startupReadiness';

export type SyncStateLabel =
  | 'initializing'
  | 'idle'
  | 'offline'
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'partial_failure'
  | 'auth_required';

export interface OfflineSyncContextValue {
  hydrated: boolean;
  hydratedUserId: string;
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  syncStatus: SyncStateLabel;
  corruptionInfo: CorruptedQueueRecord | null;
  failedOperations: QueuedOperation[];
  syncNow: () => Promise<SyncResult>;
  retryFailedOperations: () => Promise<SyncResult>;
  discardFailedOperation: (operationId: string) => Promise<void>;
  dismissCorruptionWarning: () => void;
}

const DEFAULT_CONTEXT: OfflineSyncContextValue = {
  hydrated: false,
  hydratedUserId: '',
  isSyncing: false,
  pendingCount: 0,
  failedCount: 0,
  syncStatus: 'initializing',
  corruptionInfo: null,
  failedOperations: [],
  syncNow: async () => ({ synced: 0, failed: 0, remaining: 0 }),
  retryFailedOperations: async () => ({ synced: 0, failed: 0, remaining: 0 }),
  discardFailedOperation: async () => {},
  dismissCorruptionWarning: () => {},
};

export const OfflineSyncContext = createContext<OfflineSyncContextValue | null>(null);

export function computeSyncStatus(params: {
  hydrated: boolean;
  isOffline: boolean;
  isSyncing: boolean;
  authRequired: boolean;
  failedCount: number;
  pendingCount: number;
}): SyncStateLabel {
  if (!params.hydrated) return 'initializing';
  if (params.isSyncing) return 'syncing';
  if (params.authRequired) return 'auth_required';
  if (params.failedCount > 0) return 'partial_failure';
  if (params.isOffline) return 'offline';
  if (params.pendingCount > 0) return 'pending';
  return 'synced';
}

export function OfflineSyncProvider({ children }: { children: React.ReactNode }) {
  const { userId, loading: authLoading } = useAuth();
  const { isOffline } = useNetworkStatus();

  const [hydrated, setHydrated] = useState(false);
  const [hydratedUserId, setHydratedUserId] = useState('');
  const [isSyncing, setIsSyncing] = useState<boolean>(() => offlineSync.getIsSyncing());
  const [pendingCount, setPendingCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [authRequiredUserId, setAuthRequiredUserId] = useState<string>('');
  const [corruptionInfo, setCorruptionInfo] = useState<CorruptedQueueRecord | null>(null);
  const [failedOperations, setFailedOperations] = useState<QueuedOperation[]>([]);

  const activeUserIdRef = useRef(userId);
  const isOfflineRef = useRef(isOffline);
  const refreshSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    isOfflineRef.current = isOffline;
  }, [isOffline]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshCounts = useCallback(async (targetUserId: string) => {
    const seq = ++refreshSeqRef.current;

    if (!targetUserId) {
      if (!mountedRef.current || activeUserIdRef.current !== targetUserId || refreshSeqRef.current !== seq) {
        return;
      }
      setPendingCount(0);
      setFailedCount(0);
      setFailedOperations([]);
      setCorruptionInfo(null);
      setAuthRequiredUserId('');
      setHydratedUserId('');
      setHydrated(!authLoading);
      return;
    }

    try {
      const queue = await offlineQueue.getQueue(targetUserId);
      if (!mountedRef.current || activeUserIdRef.current !== targetUserId || refreshSeqRef.current !== seq) {
        return;
      }
      const pending = queue.filter((op) => op.status === 'pending' || op.status === 'syncing').length;
      const failedOps = queue.filter((op) => op.status === 'failed');

      setPendingCount(pending);
      setFailedCount(failedOps.length);
      setFailedOperations(failedOps);
      setCorruptionInfo(offlineQueue.getCorruptionInfo?.(targetUserId) ?? null);
      setHydratedUserId(targetUserId);
      setHydrated(true);

      // Automatically sync pending operations if online and not already syncing
      if (pending > 0 && !isOfflineRef.current && !offlineSync.getIsSyncing()) {
        void offlineSync.syncPendingOperations(targetUserId);
      }
    } catch {
      if (!mountedRef.current || activeUserIdRef.current !== targetUserId || refreshSeqRef.current !== seq) {
        return;
      }
      setHydratedUserId(targetUserId);
      setHydrated(true);
    }
  }, [authLoading]);

  useEffect(() => {
    activeUserIdRef.current = userId;
    refreshSeqRef.current += 1;

    if (authLoading) {
      return;
    }

    if (!userId) {
      void Promise.resolve().then(() => refreshCounts(userId));
      return;
    }

    return onStartupContentReady(() => {
      if (mountedRef.current && activeUserIdRef.current === userId) {
        void refreshCounts(userId);
      }
    });
  }, [userId, authLoading, refreshCounts]);

  useEffect(() => {
    const unsubSync = offlineSync.subscribe((syncing) => {
      setIsSyncing(syncing);
      if (activeUserIdRef.current && !authLoading) {
        void refreshCounts(activeUserIdRef.current);
      }
    });

    const unsubQueue = offlineQueue.subscribe((eventUserId) => {
      if (eventUserId && eventUserId === activeUserIdRef.current && !authLoading) {
        void refreshCounts(eventUserId);
      }
    });

    return () => {
      unsubSync();
      unsubQueue();
    };
  }, [authLoading, refreshCounts]);

  const syncNow = useCallback(async (): Promise<SyncResult> => {
    const targetUserId = activeUserIdRef.current;
    if (!targetUserId) return { synced: 0, failed: 0, remaining: 0 };
    const res = await offlineSync.syncPendingOperations(targetUserId);
    if (mountedRef.current && activeUserIdRef.current === targetUserId) {
      setAuthRequiredUserId(res.authExpired ? targetUserId : '');
      await refreshCounts(targetUserId);
    }
    return res;
  }, [refreshCounts]);

  const retryFailedOperations = useCallback(async (): Promise<SyncResult> => {
    const targetUserId = activeUserIdRef.current;
    if (!targetUserId) return { synced: 0, failed: 0, remaining: 0 };
    const failedOps = offlineQueue.getFailedOperations
      ? await offlineQueue.getFailedOperations(targetUserId)
      : [];
    for (const op of failedOps) {
      await offlineQueue.retryFailedOperation?.(targetUserId, op.operation_id);
    }
    const res = await offlineSync.syncPendingOperations(targetUserId);
    if (mountedRef.current && activeUserIdRef.current === targetUserId) {
      setAuthRequiredUserId(res.authExpired ? targetUserId : '');
      await refreshCounts(targetUserId);
    }
    return res;
  }, [refreshCounts]);

  const dismissCorruptionWarning = useCallback(() => {
    const targetUserId = activeUserIdRef.current;
    if (!targetUserId) return;
    offlineQueue.clearCorruptionInfo?.(targetUserId);
    setCorruptionInfo(null);
  }, []);

  const discardFailedOperation = useCallback(
    async (operationId: string): Promise<void> => {
      const targetUserId = activeUserIdRef.current;
      if (!targetUserId || !operationId) return;
      await offlineQueue.remove(targetUserId, operationId);
      await refreshCounts(targetUserId);
    },
    [refreshCounts],
  );

  const isCurrentUserHydrated = hydrated && hydratedUserId === userId;
  const authRequired = Boolean(userId) && authRequiredUserId === userId;

  const syncStatus = useMemo(
    () =>
      computeSyncStatus({
        hydrated: isCurrentUserHydrated,
        isOffline,
        isSyncing,
        authRequired,
        failedCount,
        pendingCount,
      }),
    [isCurrentUserHydrated, isOffline, isSyncing, authRequired, failedCount, pendingCount],
  );

  const value = useMemo<OfflineSyncContextValue>(
    () => ({
      hydrated: isCurrentUserHydrated,
      hydratedUserId,
      isSyncing,
      pendingCount: isCurrentUserHydrated ? pendingCount : 0,
      failedCount: isCurrentUserHydrated ? failedCount : 0,
      syncStatus,
      corruptionInfo: isCurrentUserHydrated ? corruptionInfo : null,
      failedOperations: isCurrentUserHydrated ? failedOperations : [],
      syncNow,
      retryFailedOperations,
      discardFailedOperation,
      dismissCorruptionWarning,
    }),
    [
      isCurrentUserHydrated,
      hydratedUserId,
      isSyncing,
      pendingCount,
      failedCount,
      syncStatus,
      corruptionInfo,
      failedOperations,
      syncNow,
      retryFailedOperations,
      discardFailedOperation,
      dismissCorruptionWarning,
    ],
  );

  return <OfflineSyncContext.Provider value={value}>{children}</OfflineSyncContext.Provider>;
}

export { DEFAULT_CONTEXT as DEFAULT_OFFLINE_SYNC_STATE };
