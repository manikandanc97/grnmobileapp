import React, { useState, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import {
  Users,
  Boxes,
  Receipt,
  BookOpen,
  Calendar,
  Search,
  RefreshCw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SettingsGroup, SettingsRow } from '@/components/ui/SettingsRow';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { AppButton } from '@/components/ui/Button';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { formatEntityModule } from '@/components/ui/OfflineIndicator';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { isPermanentSyncError } from '@/services/offlineSync';
import { toast, createMutationAttemptId } from '@/lib/toast';
import type { QueuedOperation } from '@/services/offlineQueue';
import { Colors, LayoutTokens, Spacing, Radius, IconSizes, Typography } from '@/constants/theme';

export default function MoreScreen() {
  const router = useRouter();
  const { isOffline } = useNetworkStatus();
  const {
    hydrated,
    hydratedUserId,
    isSyncing,
    pendingCount,
    failedCount,
    syncStatus,
    failedOperations,
    syncNow,
    retryFailedOperations,
    discardFailedOperation,
  } = useOfflineSync();

  const [syncModalVisible, setSyncModalVisible] = useState(false);
  const [discardCandidate, setDiscardCandidate] = useState<QueuedOperation | null>(null);
  const [isDiscarding, setIsDiscarding] = useState(false);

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

  const renderSyncBadge = () => {
    if (!hydrated) return undefined;
    if (failedCount > 0) {
      return (
        <View style={[styles.statusBadge, styles.statusBadgeError]}>
          <Text style={[styles.statusBadgeText, styles.statusBadgeTextError]}>
            {failedCount} failed
          </Text>
        </View>
      );
    }
    if (pendingCount > 0 || syncStatus === 'auth_required') {
      return (
        <View style={[styles.statusBadge, styles.statusBadgeWarning]}>
          <Text style={[styles.statusBadgeText, styles.statusBadgeTextWarning]}>
            {pendingCount + failedCount} pending
          </Text>
        </View>
      );
    }
    return undefined;
  };

  const runManualSync = async (mode: 'retry' | 'sync') => {
    if (manualSyncRef.current || isSyncing) return;
    const startUserId = activeHydratedUserIdRef.current;
    const attemptId = createMutationAttemptId('more-manual-sync');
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
          `${syncedPrefix}${res.failed} change${res.failed === 1 ? '' : 's'} could not sync.`,
          undefined,
          attemptId,
        );
      } else if (res.synced > 0 && res.remaining === 0) {
        toast.success(
          'Sync Complete',
          `${res.synced} change${res.synced === 1 ? '' : 's'} synced.`,
          undefined,
          attemptId,
        );
      } else if (res.remaining > 0) {
        toast.info(
          'Sync Pending',
          `${res.remaining} change${res.remaining === 1 ? '' : 's'} still waiting to sync.`,
          undefined,
          attemptId,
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

  const executeDiscard = async () => {
    if (!discardCandidate || isDiscarding) return;
    const startUserId = activeHydratedUserIdRef.current;
    const targetId = discardCandidate.operation_id;
    const attemptId = createMutationAttemptId('more-discard-op');
    setIsDiscarding(true);
    try {
      await discardFailedOperation(targetId);
      if (!mountedRef.current || activeHydratedUserIdRef.current !== startUserId) return;
      setDiscardCandidate(null);
      toast.info('Change Discarded', 'Removed unsynchronized operation from queue.', undefined, attemptId);
    } finally {
      if (mountedRef.current) setIsDiscarding(false);
    }
  };

  return (
    <ScreenWrapper>
      <ScreenHeader title="More" subtitle="Manage your construction operations" />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <SettingsGroup title="Business Operations">
          <SettingsRow
            icon={<Users size={IconSizes.sm} color={Colors.light.brand} strokeWidth={2} />}
            iconBgColor={Colors.light.brandBg}
            title="Labour Attendance"
            subtitle="Daily attendance and workers"
            onPress={() => safePush(router, '/(app)/labor')}
          />
          <SettingsRow
            icon={<Calendar size={IconSizes.sm} color={Colors.light.brand} strokeWidth={2} />}
            iconBgColor={Colors.light.brandBg}
            title="Weekly Salary"
            subtitle="Worker wages and salary reports"
            onPress={() => safePush(router, '/(app)/labor/weekly')}
          />
          <SettingsRow
            icon={<Boxes size={IconSizes.sm} color={Colors.light.brand} strokeWidth={2} />}
            iconBgColor={Colors.light.brandBg}
            title="Materials"
            subtitle="Purchases and stock"
            onPress={() => safePush(router, '/(app)/materials')}
          />
          <SettingsRow
            icon={<Receipt size={IconSizes.sm} color={Colors.light.brand} strokeWidth={2} />}
            iconBgColor={Colors.light.brandBg}
            title="Expenses"
            subtitle="Daily site expenses"
            onPress={() => safePush(router, '/(app)/expenses')}
            hideDivider
          />
        </SettingsGroup>

        <SettingsGroup title="Finance">
          <SettingsRow
            icon={<BookOpen size={IconSizes.sm} color={Colors.light.brand} strokeWidth={2} />}
            iconBgColor={Colors.light.brandBg}
            title="Accounts"
            subtitle="Ledger & Cash Book"
            onPress={() => safePush(router, '/(app)/cash-book')}
            hideDivider
          />
        </SettingsGroup>

        <SettingsGroup title="Tools">
          <SettingsRow
            icon={<Search size={IconSizes.sm} color={Colors.light.brand} strokeWidth={2} />}
            iconBgColor={Colors.light.brandBg}
            title="Smart Search"
            subtitle="Purchases, stock & expenses"
            onPress={() => safePush(router, '/(app)/search')}
          />
          <SettingsRow
            icon={<RefreshCw size={IconSizes.sm} color={Colors.light.brand} strokeWidth={2} />}
            iconBgColor={Colors.light.brandBg}
            title="Data Synchronization"
            subtitle="Manage pending offline changes"
            value={renderSyncBadge()}
            onPress={() => setSyncModalVisible(true)}
            hideDivider
          />
        </SettingsGroup>
      </ScrollView>

      <BottomSheetModal
        visible={syncModalVisible}
        title="Data Synchronization"
        onClose={() => setSyncModalVisible(false)}
        closeAccessibilityLabel="Close data synchronization"
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.syncSheetContent}
        >
          <View style={styles.syncSummaryCard}>
            <View style={styles.syncSummaryRow}>
              {failedCount > 0 || syncStatus === 'auth_required' ? (
                <AlertTriangle size={20} color={Colors.light.warning} />
              ) : (
                <CheckCircle2 size={20} color={Colors.light.success} />
              )}
              <View style={styles.syncSummaryTextWrap}>
                <Text style={styles.syncSummaryTitle}>
                  {isOffline
                    ? 'Device is Offline'
                    : failedCount > 0
                      ? `${failedCount} change${failedCount === 1 ? '' : 's'} failed to sync`
                      : pendingCount > 0
                        ? `${pendingCount} pending change${pendingCount === 1 ? '' : 's'}`
                        : 'All Data Synchronized'}
                </Text>
                <Text style={styles.syncSummarySubtitle}>
                  {isOffline
                    ? 'Changes are queued locally and will sync when online.'
                    : syncStatus === 'auth_required'
                      ? 'Please sign in again to resume synchronization.'
                      : 'Local offline queue is connected and ready.'}
                </Text>
              </View>
            </View>

            <View style={styles.syncActionRow}>
              <AppButton
                title={failedCount > 0 ? 'Retry Failed' : 'Sync Now'}
                size="compact"
                variant="primary"
                loading={isSyncing}
                disabled={isOffline || isSyncing}
                onPress={() => {
                  void runManualSync(failedCount > 0 ? 'retry' : 'sync');
                }}
              />
            </View>
          </View>

          {failedOperations.length > 0 && (
            <View style={styles.failedList}>
              <Text style={styles.failedSectionTitle}>Failed Operations</Text>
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
                          styles.opBadge,
                          isPermanent ? styles.opBadgePermanent : styles.opBadgeTransient,
                        ]}
                      >
                        <Text
                          style={[
                            styles.opBadgeText,
                            isPermanent ? styles.opBadgeTextPermanent : styles.opBadgeTextTransient,
                          ]}
                        >
                          {isPermanent ? 'Action Needed' : 'Retryable'}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.opReason}>
                      {op.last_error || 'Synchronization failed.'}
                    </Text>
                    <View style={styles.opActions}>
                      <AppButton
                        title="Retry"
                        size="compact"
                        variant="primary"
                        loading={isSyncing}
                        disabled={isOffline || isSyncing}
                        onPress={() => {
                          void runManualSync('retry');
                        }}
                        style={styles.opActionBtn}
                      />
                      <AppButton
                        title="Discard"
                        size="compact"
                        variant="outline"
                        disabled={isSyncing}
                        icon={<Trash2 size={14} color={Colors.light.error} />}
                        onPress={() => setDiscardCandidate(op)}
                        textStyle={{ color: Colors.light.error }}
                        style={styles.opActionBtn}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      </BottomSheetModal>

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
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: LayoutTokens.screenHorizontal,
    paddingBottom: Spacing.xl,
  },
  statusBadge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  statusBadgeWarning: {
    backgroundColor: Colors.light.warningBg,
  },
  statusBadgeError: {
    backgroundColor: Colors.light.errorBg,
  },
  statusBadgeText: {
    ...Typography.caption,
    fontWeight: '600',
  },
  statusBadgeTextWarning: {
    color: Colors.light.warning,
  },
  statusBadgeTextError: {
    color: Colors.light.error,
  },
  syncSheetContent: {
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.md,
    gap: Spacing.md,
  },
  syncSummaryCard: {
    backgroundColor: Colors.light.background,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.md,
    gap: Spacing.smd,
  },
  syncSummaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.smd,
  },
  syncSummaryTextWrap: {
    flex: 1,
  },
  syncSummaryTitle: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  syncSummarySubtitle: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  syncActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  failedList: {
    gap: Spacing.sm,
  },
  failedSectionTitle: {
    ...Typography.formLabel,
    color: Colors.light.textSecondary,
  },
  opCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  opHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  opModule: {
    ...Typography.cardTitle,
    color: Colors.light.text,
    flex: 1,
  },
  opBadge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  opBadgePermanent: {
    backgroundColor: Colors.light.errorBg,
  },
  opBadgeTransient: {
    backgroundColor: Colors.light.warningBg,
  },
  opBadgeText: {
    ...Typography.caption,
    fontWeight: '600',
  },
  opBadgeTextPermanent: {
    color: Colors.light.error,
  },
  opBadgeTextTransient: {
    color: Colors.light.warning,
  },
  opReason: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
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
