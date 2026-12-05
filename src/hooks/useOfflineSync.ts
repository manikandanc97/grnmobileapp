import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { offlineSync, SyncResult } from '@/services/offlineSync';
import { CorruptedQueueRecord, offlineQueue, QueuedOperation } from '@/services/offlineQueue';

export type SyncStateLabel = 'idle' | 'syncing' | 'synced' | 'partial_failure' | 'auth_required';

export interface UseOfflineSyncResult {
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  syncStatus: SyncStateLabel;
  corruptionInfo: CorruptedQueueRecord | null;
  failedOperations: QueuedOperation[];
  syncNow: () => Promise<SyncResult>;
  retryFailedOperations: () => Promise<SyncResult>;
  dismissCorruptionWarning: () => void;
}

export function useOfflineSync(): UseOfflineSyncResult {
  const { session } = useAuth();
  const userId = session?.user?.id || '';

  const [isSyncing, setIsSyncing] = useState<boolean>(() => offlineSync.getIsSyncing());
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [failedCount, setFailedCount] = useState<number>(0);
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [corruptionInfo, setCorruptionInfo] = useState<CorruptedQueueRecord | null>(null);
  const [failedOperations, setFailedOperations] = useState<QueuedOperation[]>([]);

  const refreshCounts = useCallback(async () => {
    if (!userId) {
      setPendingCount(0);
      setFailedCount(0);
      setFailedOperations([]);
      setCorruptionInfo(null);
      return;
    }
    const [pending, failed, failedOps] = await Promise.all([
      offlineQueue.getPendingCount(userId),
      offlineQueue.getFailedCount(userId),
      offlineQueue.getFailedOperations ? offlineQueue.getFailedOperations(userId) : Promise.resolve([]),
    ]);
    setPendingCount(pending);
    setFailedCount(failed);
    setFailedOperations(failedOps);
    setCorruptionInfo(offlineQueue.getCorruptionInfo?.(userId) ?? null);
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refreshCounts();

    const unsubSync = offlineSync.subscribe((syncing, count) => {
      setIsSyncing(syncing);
      setPendingCount(count);
      refreshCounts();
    });

    const unsubQueue = offlineQueue.subscribe((eventUserId, count) => {
      if (eventUserId === userId) {
        setPendingCount(count);
        refreshCounts();
      }
    });

    return () => {
      unsubSync();
      unsubQueue();
    };
  }, [userId, refreshCounts]);

  const syncNow = useCallback(async () => {
    const res = await offlineSync.syncPendingOperations(userId);
    setAuthRequired(Boolean(res.authExpired));
    await refreshCounts();
    return res;
  }, [userId, refreshCounts]);

  const retryFailedOperations = useCallback(async () => {
    if (!userId) return { synced: 0, failed: 0, remaining: 0 };
    const failedOps = offlineQueue.getFailedOperations
      ? await offlineQueue.getFailedOperations(userId)
      : [];
    for (const op of failedOps) {
      await offlineQueue.retryFailedOperation?.(userId, op.operation_id);
    }
    const res = await offlineSync.syncPendingOperations(userId);
    setAuthRequired(Boolean(res.authExpired));
    await refreshCounts();
    return res;
  }, [userId, refreshCounts]);

  const dismissCorruptionWarning = useCallback(() => {
    if (!userId) return;
    offlineQueue.clearCorruptionInfo?.(userId);
    setCorruptionInfo(null);
  }, [userId]);

  const syncStatus: SyncStateLabel = isSyncing
    ? 'syncing'
    : authRequired
      ? 'auth_required'
      : failedCount > 0
        ? 'partial_failure'
        : pendingCount === 0
          ? 'synced'
          : 'idle';

  return {
    isSyncing,
    pendingCount,
    failedCount,
    syncStatus,
    corruptionInfo,
    failedOperations,
    syncNow,
    retryFailedOperations,
    dismissCorruptionWarning,
  };
}
