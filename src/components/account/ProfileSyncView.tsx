import React from 'react';
import { View } from 'react-native';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { AppButton } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatEntityModule } from '@/components/ui/OfflineIndicator';
import { isPermanentSyncError } from '@/services/offlineSync';
import type { QueuedOperation } from '@/services/offlineQueue';
import type { SyncStateLabel } from '@/hooks/useOfflineSync';
import { ButtonTokens, IconSizes } from '@/constants/theme';

interface ProfileSyncViewProps {
  isOffline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  syncStatus: SyncStateLabel;
  failedOperations: QueuedOperation[];
  discardCandidate: QueuedOperation | null;
  isDiscarding: boolean;
  onRunManualSync: (mode: 'retry' | 'sync') => void;
  onSelectDiscard: (op: QueuedOperation | null) => void;
  onExecuteDiscard: () => void;
}

export function ProfileSyncView({
  isOffline,
  isSyncing,
  pendingCount,
  failedCount,
  syncStatus,
  failedOperations,
  discardCandidate,
  isDiscarding,
  onRunManualSync,
  onSelectDiscard,
  onExecuteDiscard,
}: ProfileSyncViewProps) {
  return (
    <View className="pt-xs pb-md gap-md">
      <View className="bg-surface rounded-lg border border-border p-md gap-smd">
        <View className="flex-row items-start gap-smd">
          {failedCount > 0 || syncStatus === 'auth_required' ? (
            <AppIcon name="warning" size={IconSizes.md} tone="warning" />
          ) : (
            <AppIcon name="success" size={IconSizes.md} tone="success" />
          )}
          <View className="flex-1 min-w-0">
            <View className="flex-row items-center justify-between gap-xs">
              <Text variant="large" className="text-heading flex-1 min-w-0">
                {isOffline
                  ? 'Device is Offline'
                  : failedCount > 0
                    ? `${failedCount} change${failedCount === 1 ? '' : 's'} failed to sync`
                    : pendingCount > 0
                      ? `${pendingCount} pending change${pendingCount === 1 ? '' : 's'}`
                      : 'All Data Synchronized'}
              </Text>
              <HelpInfoButton
                helpId="sync.offline_and_queue"
                calculation={
                  {
                    heading: 'Sync Queue Status',
                    formula: 'Total Queued = Pending + Failed',
                    rows: [
                      { label: 'Network', value: isOffline ? 'Offline' : 'Online' },
                      { label: 'Pending Changes', value: String(pendingCount) },
                      { label: 'Failed Changes', value: String(failedCount) },
                      {
                        label: 'Sync State',
                        value:
                          failedCount > 0
                            ? 'Needs Retry'
                            : pendingCount > 0
                              ? 'Pending Sync'
                              : 'All Synced',
                        operator: '=',
                        isResult: true,
                      },
                    ],
                  } satisfies HelpCalculationData
                }
                accessibilityLabel="Help for Data Synchronization"
              />
            </View>
            <Text variant="muted" className="text-foreground-secondary mt-0.5">
              {isOffline
                ? 'Changes are queued locally and will sync when online.'
                : syncStatus === 'auth_required'
                  ? 'Please sign in again to resume synchronization.'
                  : 'Local offline queue is connected and ready.'}
            </Text>
          </View>
        </View>

        <View className="flex-row justify-end">
          <AppButton
            title={failedCount > 0 ? 'Retry Failed' : 'Sync Now'}
            size="compact"
            variant="primary"
            loading={isSyncing}
            disabled={isOffline || isSyncing}
            icon={<AppIcon name="sync" size={ButtonTokens.compactIconSize} tone="onPrimary" />}
            onPress={() => onRunManualSync(failedCount > 0 ? 'retry' : 'sync')}
          />
        </View>
      </View>

      {discardCandidate ? (
        <View className="bg-error-bg rounded-md border border-error p-md gap-xs">
          <Text variant="large" className="text-error">
            Discard Unsynchronized Change?
          </Text>
          <Text variant="muted" className="text-foreground">
            This will permanently remove the pending {discardCandidate.operation_type} operation
            for {formatEntityModule(discardCandidate.entity_type)} from your offline queue. It
            will not be saved to the server and cannot be undone.
          </Text>
          <View className="flex-row gap-sm mt-xs">
            <AppButton
              title="Cancel"
              size="compact"
              variant="secondary"
              disabled={isDiscarding}
              icon={<AppIcon name="close" size={ButtonTokens.compactIconSize} tone="default" />}
              onPress={() => onSelectDiscard(null)}
              className="flex-1"
            />
            <AppButton
              title="Discard"
              size="compact"
              variant="destructive"
              loading={isDiscarding}
              disabled={isDiscarding}
              icon={<AppIcon name="delete" size={ButtonTokens.compactIconSize} tone="onPrimary" />}
              onPress={onExecuteDiscard}
              className="flex-1"
            />
          </View>
        </View>
      ) : null}

      {failedOperations.length > 0 ? (
        <View className="gap-sm">
          <Text variant="default" className="text-form-label text-foreground-secondary">
            Failed Operations
          </Text>
          {failedOperations.map((op) => {
            const isPermanent =
              op.error_category === 'permanent' ||
              (!op.error_category && isPermanentSyncError({ message: op.last_error }));
            return (
              <View
                key={op.operation_id}
                className="bg-surface rounded-md border border-border p-md gap-xs"
              >
                <View className="flex-row items-center justify-between gap-sm">
                  <Text variant="large" className="text-heading flex-1">
                    {formatEntityModule(op.entity_type)} • {op.operation_type.toUpperCase()}
                  </Text>
                  <StatusBadge
                    status={isPermanent ? 'Action Needed' : 'Retryable'}
                    type={isPermanent ? 'error' : 'warning'}
                    compact
                    showDot={false}
                  />
                </View>
                <Text variant="muted" className="text-foreground-secondary">
                  {op.last_error || 'Synchronization failed.'}
                </Text>
                <View className="flex-row gap-sm mt-xs">
                  <AppButton
                    title="Retry"
                    size="compact"
                    variant="primary"
                    loading={isSyncing}
                    disabled={isOffline || isSyncing}
                    icon={<AppIcon name="refresh" size={ButtonTokens.compactIconSize} tone="onPrimary" />}
                    onPress={() => onRunManualSync('retry')}
                    className="flex-1"
                  />
                  <AppButton
                    title="Discard"
                    size="compact"
                    variant="outline"
                    disabled={isSyncing || isDiscarding}
                    icon={<AppIcon name="delete" size={ButtonTokens.compactIconSize} tone="error" />}
                    onPress={() => onSelectDiscard(op)}
                    textClassName="text-error"
                    className="flex-1"
                  />
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
