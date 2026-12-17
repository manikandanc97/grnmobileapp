import React, { useState, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, Modal, ScrollView } from 'react-native';
import { CloudOff, RefreshCw, AlertTriangle, X, Trash2 } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Typography, Radius, Colors, Spacing, Shadows, TouchTargets } from '@/constants/theme';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { AppButton } from '@/components/ui/Button';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { isPermanentSyncError } from '@/services/offlineSync';
import { toast, createMutationAttemptId } from '@/lib/toast';
import { resetExitAttempt } from '@/lib/doubleBackExit';
import type { EntityType, QueuedOperation } from '@/services/offlineQueue';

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

const ENTITY_LABELS: Record<EntityType, string> = {
  sites: 'Sites',
  materials: 'Materials',
  material_movements: 'Material Stock Movement',
  expenses: 'Expenses',
  site_labor: 'Daily Labour',
  site_cash: 'Cash Book',
  notifications: 'Notifications',
  site_salary_settings: 'Salary Settings',
  weekly_labour_settlements: 'Weekly Salary Settlement',
};

export function formatEntityModule(entityType: EntityType): string {
  return ENTITY_LABELS[entityType] || entityType;
}

export function formatCacheTime(isoString?: string | null): string | null {
  if (!isoString || typeof isoString !== 'string') return null;
  const trimmed = isoString.trim();
  if (!trimmed) return null;
  try {
    const date = new Date(trimmed);
    if (isNaN(date.getTime())) return null;
    const hours24 = date.getHours();
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const period = hours24 >= 12 ? 'PM' : 'AM';
    const hours12 = hours24 % 12 || 12;
    return `${hours12}:${minutes} ${period}`;
  } catch {
    return null;
  }
}

export function formatOfflineIndicatorText(lastUpdated?: string | null): string {
  const formattedTime = formatCacheTime(lastUpdated);
  if (formattedTime) {
    return `Offline • Saved at ${formattedTime}`;
  }
  return 'Offline • Showing saved data';
}

export function OfflineIndicator({
  lastUpdated,
  onRefresh,
  onRetry,
  isRefreshing = false,
  style,
}: OfflineIndicatorProps) {
  const insets = useSafeAreaInsets();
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

  let displayText = formatOfflineIndicatorText(lastUpdated);
  if (!hydrated) {
    displayText = formatOfflineIndicatorText(lastUpdated);
  } else if (corruptionInfo) {
    displayText = 'Offline queue recovery notice: corrupted entry quarantined.';
  } else if (isSyncing) {
    const totalSyncing = pendingCount + failedCount;
    displayText =
      totalSyncing > 0
        ? `Syncing ${totalSyncing} change${totalSyncing === 1 ? '' : 's'}…`
        : 'Syncing pending changes…';
  } else if (syncStatus === 'auth_required') {
    displayText = `Sign in required to sync ${pendingCount + failedCount} pending change${pendingCount + failedCount === 1 ? '' : 's'}`;
  } else if (failedCount > 0 && pendingCount > 0) {
    displayText = `${pendingCount} pending • ${failedCount} failed sync`;
  } else if (failedCount > 0) {
    displayText = `${failedCount} change${failedCount === 1 ? '' : 's'} failed to sync`;
  } else if (!isOffline && pendingCount > 0) {
    displayText = `${pendingCount} pending change${pendingCount === 1 ? '' : 's'} waiting to sync`;
  } else if (isOffline && pendingCount > 0) {
    displayText = `${formatOfflineIndicatorText(lastUpdated)} • ${pendingCount} pending`;
  }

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

  const handleConfirmDiscard = (op: QueuedOperation) => {
    setDiscardCandidate(op);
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

      <Modal
        visible={detailsVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setDetailsVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismiss} onPress={() => setDetailsVisible(false)} />
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, Spacing.lg) }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleWrap}>
                <AlertTriangle size={18} color={Colors.light.warning} />
                <Text style={styles.modalTitle}>Sync Failure Details</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close sync failure details"
                onPress={() => setDetailsVisible(false)}
                style={styles.closeBtn}
              >
                <X size={20} color={Colors.light.textSecondary} />
              </Pressable>
            </View>

            <ScrollView style={styles.modalList} contentContainerStyle={styles.modalListContent}>
              {failedOperations.map((op) => {
                const isPermanent =
                  op.error_category === 'permanent' ||
                  (!op.error_category && isPermanentSyncError({ message: op.last_error }));
                return (
                  <View key={op.operation_id} style={styles.opCard}>
                    <View style={styles.opHeader}>
                      <Text style={styles.opModule}>
                        {formatEntityModule(op.entity_type)} • {op.operation_type.toUpperCase()}
                      </Text>
                      <View
                        style={[
                          styles.badge,
                          isPermanent ? styles.badgePermanent : styles.badgeTransient,
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgeText,
                            isPermanent ? styles.badgeTextPermanent : styles.badgeTextTransient,
                          ]}
                        >
                          {isPermanent ? 'Action Needed' : 'Retryable'}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.opReason}>
                      {op.last_error || 'Synchronization failed.'}
                    </Text>
                    <Text style={styles.opMeta}>
                      Record: {op.entity_id} • Attempts: {op.retry_count}
                    </Text>
                    <View style={styles.opActions}>
                      <AppButton
                        title="Retry"
                        size="compact"
                        variant="primary"
                        loading={isSyncing}
                        disabled={isOffline || isSyncing}
                        onPress={() => {
                          void runManualSync('retry', true);
                        }}
                        style={styles.opActionBtn}
                      />
                      <AppButton
                        title="Discard"
                        size="compact"
                        variant="outline"
                        disabled={isSyncing}
                        icon={<Trash2 size={14} color={Colors.light.error} />}
                        onPress={() => handleConfirmDiscard(op)}
                        textStyle={{ color: Colors.light.error }}
                        style={styles.opActionBtn}
                      />
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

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
    minHeight: 36,
    paddingVertical: 6,
    paddingHorizontal: 10,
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'flex-end',
  },
  modalDismiss: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.md,
    maxHeight: '75%',
    ...Shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  modalTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalTitle: {
    ...Typography.sectionTitle,
    color: Colors.light.text,
  },
  closeBtn: {
    width: TouchTargets.min,
    height: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalList: {
    marginTop: Spacing.sm,
  },
  modalListContent: {
    gap: Spacing.sm,
    paddingBottom: Spacing.md,
  },
  opCard: {
    backgroundColor: Colors.light.background,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.md,
    gap: 6,
  },
  opHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  opModule: {
    ...Typography.cardTitle,
    fontSize: 14,
    color: Colors.light.text,
    flex: 1,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  badgePermanent: {
    backgroundColor: Colors.light.errorBg,
  },
  badgeTransient: {
    backgroundColor: Colors.light.warningBg,
  },
  badgeText: {
    ...Typography.caption,
    fontSize: 11,
    fontWeight: '700',
  },
  badgeTextPermanent: {
    color: Colors.light.error,
  },
  badgeTextTransient: {
    color: Colors.light.warning,
  },
  opReason: {
    ...Typography.body,
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.textSecondary,
  },
  opMeta: {
    ...Typography.caption,
    color: Colors.light.textMuted,
  },
  opActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  opActionBtn: {
    flex: 1,
  },
});
