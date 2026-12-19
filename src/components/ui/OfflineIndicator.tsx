import React, { useState, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { CloudOff, RefreshCw, AlertTriangle } from 'lucide-react-native';
import { Typography, Radius, Colors, TouchTargets } from '@/constants/theme';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { toast, createMutationAttemptId } from '@/lib/toast';
import { resetExitAttempt } from '@/lib/doubleBackExit';
import type { QueuedOperation } from '@/services/offlineQueue';
import {
  buildOfflineDisplayText,
  formatCacheTime,
  formatEntityModule,
  formatOfflineIndicatorText,
} from '@/components/ui/offline/offlineIndicatorFormatters';
import { SyncFailureDetailsSheet } from '@/components/ui/offline/SyncFailureDetailsSheet';

export { formatCacheTime, formatEntityModule, formatOfflineIndicatorText };

function useOfflineSyncSafe(): ReturnType<typeof import('@/hooks/useOfflineSync').useOfflineSync> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@/hooks/useOfflineSync') as typeof import('@/hooks/useOfflineSync');
    return mod.useOfflineSync();
  } catch {
    return {
      hydrated: false,
      hydratedUserId: '',
      isSyncing: false,
      pendingCount: 0,
      failedCount: 0,
      syncStatus: 'idle',
      corruptionInfo: null,
      failedOperations: [],
      syncNow: async () => ({ synced: 0, failed: 0, remaining: 0 }),
      retryFailedOperations: async () => ({ synced: 0, failed: 0, remaining: 0 }),
      discardFailedOperation: async () => {},
      dismissCorruptionWarning: () => {},
    };
  }
}

export interface OfflineIndicatorProps {
  lastUpdated?: string | null;
  onRefresh?: () => void;
  onRetry?: () => void;
  isRefreshing?: boolean;
  style?: any;
}

export function OfflineIndicator({
  lastUpdated,
  onRefresh,
  onRetry,
  isRefreshing = false,
  style,
}: OfflineIndicatorProps) {
  const { isOffline } = useNetworkStatus();
  const {
    hydrated,
    hydratedUserId,
    isSyncing,
    pendingCount,
    failedCount,
    syncStatus,
    corruptionInfo,
    failedOperations,
    retryFailedOperations,
    discardFailedOperation,
    syncNow,
    dismissCorruptionWarning,
  } = useOfflineSyncSafe();

  const [detailsVisible, setDetailsVisible] = useState(false);
  const [discardCandidate, setDiscardCandidate] = useState<QueuedOperation | null>(null);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [corruptionDialogVisible, setCorruptionDialogVisible] = useState(false);

  const mountedRef = useRef(true);
  const manualSyncRef = useRef(false);
  const activeHydratedUserIdRef = useRef(hydratedUserId);
  useEffect(() => {
    activeHydratedUserIdRef.current = hydratedUserId;
  }, [hydratedUserId]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    resetExitAttempt({ dismissToast: true });
  }, [detailsVisible, discardCandidate, corruptionDialogVisible]);

  const hasSyncAlert =
    hydrated &&
    (pendingCount > 0 ||
      failedCount > 0 ||
      syncStatus === 'auth_required' ||
      Boolean(corruptionInfo));

  if (!isOffline && !hasSyncAlert) return null;

  const displayText = buildOfflineDisplayText({
    hydrated,
    isOffline,
    isSyncing,
    pendingCount,
    failedCount,
    syncStatus,
    corruptionInfo,
    lastUpdated,
  });

  const runManualSync = async (mode: 'retry' | 'sync', closeModalOnSuccess = false) => {
    if (manualSyncRef.current || isSyncing) return;
    const startUserId = activeHydratedUserIdRef.current;
    const attemptId = createMutationAttemptId('manual-sync');
    manualSyncRef.current = true;
    try {
      const res = mode === 'retry' ? await retryFailedOperations() : await syncNow();
      if (!mountedRef.current || activeHydratedUserIdRef.current !== startUserId) return;
      if (res.authExpired) {
        toast.error('Sign In Required', 'Please sign in again to sync pending changes.', undefined, attemptId);
      } else if (res.failed > 0) {
        const syncedPrefix = res.synced > 0 ? `${res.synced} synced, ` : '';
        toast.error(
          'Sync Failed',
          `${syncedPrefix}${res.failed} change${res.failed === 1 ? '' : 's'} could not sync. Tap for details.`,
          undefined,
          attemptId
        );
      } else if (res.synced > 0 && res.remaining > 0) {
        toast.warning(
          'Partially Synced',
          `${res.synced} synced, ${res.remaining} pending.`,
          undefined,
          attemptId
        );
      } else if (res.synced > 0 && res.remaining === 0) {
        toast.success(
          'Sync Complete',
          `${res.synced} change${res.synced === 1 ? '' : 's'} synced.`,
          undefined,
          attemptId
        );
        if (closeModalOnSuccess && failedOperations.length <= 1) {
          setDetailsVisible(false);
        }
      } else if (res.remaining > 0) {
        toast.info(
          'Sync Pending',
          `${res.remaining} change${res.remaining === 1 ? '' : 's'} still waiting to sync.`,
          undefined,
          attemptId
        );
      } else {
        toast.info('Up to Date', 'All changes are already synced.', undefined, attemptId);
      }
    } catch {
      if (mountedRef.current && activeHydratedUserIdRef.current === startUserId) {
        toast.error('Sync Failed', 'Unable to sync pending changes. Please try again.', undefined, attemptId);
      }
    } finally {
      manualSyncRef.current = false;
    }
  };

  const handleAction = () => {
    if (corruptionInfo) {
      setCorruptionDialogVisible(true);
      return;
    }
    if (!isOffline && failedCount > 0) {
      void runManualSync('retry');
      return;
    }
    if (!isOffline && pendingCount > 0) {
      void runManualSync('sync');
      return;
    }
    (onRetry || onRefresh)?.();
  };

  const executeDiscard = async () => {
    if (!discardCandidate || isDiscarding) return;
    const startUserId = activeHydratedUserIdRef.current;
    const targetId = discardCandidate.operation_id;
    const attemptId = createMutationAttemptId('discard-op');
    setIsDiscarding(true);
    try {
      await discardFailedOperation(targetId);
      if (!mountedRef.current || activeHydratedUserIdRef.current !== startUserId) return;
      setDiscardCandidate(null);
      toast.info('Change Discarded', 'Removed unsynchronized operation from queue.', undefined, attemptId);
      if (failedOperations.length <= 1) {
        setDetailsVisible(false);
      }
    } finally {
      if (mountedRef.current) setIsDiscarding(false);
    }
  };

  const showAction =
    Boolean(corruptionInfo) ||
    (!isOffline && (failedCount > 0 || pendingCount > 0)) ||
    Boolean(onRetry || onRefresh);
  const actionLabel = corruptionInfo
    ? 'Details'
    : isRefreshing || isSyncing
      ? 'Syncing…'
      : failedCount > 0 && !isOffline
        ? 'Retry Sync'
        : !isOffline && pendingCount > 0
          ? 'Sync Now'
          : 'Retry';

  const canOpenDetails = hydrated && failedCount > 0 && failedOperations.length > 0;

  return (
    <>
      <View style={[styles.container, style]}>
        <Pressable
          style={styles.left}
          disabled={!canOpenDetails}
          onPress={() => {
            if (canOpenDetails) setDetailsVisible(true);
          }}
          accessibilityRole={canOpenDetails ? 'button' : undefined}
          accessibilityLabel={canOpenDetails ? `${displayText}. Tap for failure details.` : undefined}
        >
          {failedCount > 0 || corruptionInfo || syncStatus === 'auth_required' ? (
            <AlertTriangle size={14} color={Colors.light.warning} />
          ) : (
            <CloudOff size={14} color={Colors.light.warning} />
          )}
          <Text style={styles.text}>
            {displayText}
            {canOpenDetails ? ' • Tap for details' : ''}
          </Text>
        </Pressable>
        {showAction && (
          <Pressable
            onPress={handleAction}
            disabled={isRefreshing || isSyncing}
            style={({ pressed }) => [styles.refreshButton, pressed && styles.refreshPressed]}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
          >
            <RefreshCw
              size={12}
              color={Colors.light.warning}
              style={isRefreshing || isSyncing ? styles.spinning : undefined}
            />
            <Text style={styles.refreshText}>{actionLabel}</Text>
          </Pressable>
        )}
      </View>

      <SyncFailureDetailsSheet
        visible={detailsVisible}
        isOffline={isOffline}
        isSyncing={isSyncing}
        isDiscarding={isDiscarding}
        failedOperations={failedOperations}
        onClose={() => setDetailsVisible(false)}
        onRetryAll={() => {
          void runManualSync('retry', true);
        }}
        onConfirmDiscard={setDiscardCandidate}
      />

      <ConfirmDeleteDialog
        visible={Boolean(discardCandidate)}
        title="Discard Unsynchronized Change?"
        message={
          discardCandidate
            ? `This will permanently remove the pending ${discardCandidate.operation_type} operation for ${formatEntityModule(discardCandidate.entity_type)} from your offline queue. It will not be saved to the server and cannot be undone.`
            : ''
        }
        confirmText="Discard"
        cancelText="Cancel"
        loading={isDiscarding}
        onConfirm={() => void executeDiscard()}
        onCancel={() => {
          if (!isDiscarding) setDiscardCandidate(null);
        }}
      />

      <ErrorDialog
        visible={corruptionDialogVisible}
        title="Offline Queue Recovery"
        message="Some corrupted offline queue data was safely quarantined so valid records were preserved."
        closeText="Keep Notice"
        retryText="Acknowledge"
        onClose={() => setCorruptionDialogVisible(false)}
        onRetry={dismissCorruptionWarning}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.warningBg,
    borderColor: Colors.light.warningBg,
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: Radius.md,
    marginHorizontal: 16,
    marginVertical: 6,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  text: {
    ...Typography.caption,
    fontSize: 12,
    color: Colors.light.warning,
    fontWeight: '600',
    flexShrink: 1,
  },
  refreshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: TouchTargets.min,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.accentBg,
  },
  refreshPressed: {
    opacity: 0.7,
  },
  refreshText: {
    ...Typography.buttonCompact,
    color: Colors.light.warning,
  },
  spinning: {
    opacity: 0.6,
  },
});
