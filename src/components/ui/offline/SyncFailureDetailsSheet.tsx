import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Trash2 } from 'lucide-react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { ButtonTokens, Typography, Radius, Colors, Spacing } from '@/constants/theme';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { AppButton } from '@/components/ui/Button';
import { isPermanentSyncError } from '@/services/offlineSync';
import type { QueuedOperation } from '@/services/offlineQueue';
import { formatEntityModule } from '@/components/ui/offline/offlineIndicatorFormatters';

interface SyncFailureDetailsSheetProps {
  visible: boolean;
  isOffline: boolean;
  isSyncing: boolean;
  isDiscarding: boolean;
  failedOperations: QueuedOperation[];
  onClose: () => void;
  onRetryAll: () => void;
  onConfirmDiscard: (op: QueuedOperation) => void;
}

export function SyncFailureDetailsSheet({
  visible,
  isOffline,
  isSyncing,
  isDiscarding,
  failedOperations,
  onClose,
  onRetryAll,
  onConfirmDiscard,
}: SyncFailureDetailsSheetProps) {
  return (
    <BottomSheetModal
      visible={visible}
      title="Sync Failure Details"
      onClose={onClose}
      closeAccessibilityLabel="Close sync failure details"
      dismissible={!isSyncing && !isDiscarding}
      dismissOnBackdropPress={!isSyncing && !isDiscarding}
      scrollable
      keyboardAware={false}
      maxHeight="75%"
      scrollContentClassName="gap-sm pt-xs pb-md"
    >
      <View style={styles.modalListContent}>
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
                  icon={<AppIcon name="refresh" size={ButtonTokens.compactIconSize} tone="onPrimary" />}
                  onPress={onRetryAll}
                  style={styles.opActionBtn}
                />
                <AppButton
                  title="Discard"
                  size="compact"
                  variant="outline"
                  disabled={isSyncing}
                  icon={<Trash2 size={14} color={Colors.light.error} />}
                  onPress={() => onConfirmDiscard(op)}
                  textStyle={{ color: Colors.light.error }}
                  style={styles.opActionBtn}
                />
              </View>
            </View>
          );
        })}
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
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
