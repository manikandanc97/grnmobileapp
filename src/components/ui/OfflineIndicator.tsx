import React from 'react';
import { View, Text, StyleSheet, Pressable, Alert } from 'react-native';
import { CloudOff, RefreshCw, AlertTriangle } from 'lucide-react-native';
import { Typography, Radius, Colors } from '@/constants/theme';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

function useOfflineSyncSafe(): ReturnType<typeof import('@/hooks/useOfflineSync').useOfflineSync> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@/hooks/useOfflineSync') as typeof import('@/hooks/useOfflineSync');
    return mod.useOfflineSync();
  } catch {
    return {
      isSyncing: false,
      pendingCount: 0,
      failedCount: 0,
      syncStatus: 'idle',
      corruptionInfo: null,
      failedOperations: [],
      syncNow: async () => ({ synced: 0, failed: 0, remaining: 0 }),
      retryFailedOperations: async () => ({ synced: 0, failed: 0, remaining: 0 }),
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
  const { isOffline } = useNetworkStatus();
  const {
    isSyncing,
    pendingCount,
    failedCount,
    syncStatus,
    corruptionInfo,
    retryFailedOperations,
    syncNow,
    dismissCorruptionWarning,
  } = useOfflineSyncSafe();

  const hasSyncAlert =
    pendingCount > 0 ||
    failedCount > 0 ||
    syncStatus === 'auth_required' ||
    Boolean(corruptionInfo);

  if (!isOffline && !hasSyncAlert) return null;

  let displayText = formatOfflineIndicatorText(lastUpdated);
  if (corruptionInfo) {
    displayText = 'Offline queue recovery notice: corrupted entry quarantined.';
  } else if (syncStatus === 'auth_required') {
    displayText = `Sign in required to sync ${pendingCount + failedCount} pending change${pendingCount + failedCount === 1 ? '' : 's'}`;
  } else if (failedCount > 0 && pendingCount > 0) {
    displayText = `${pendingCount} pending • ${failedCount} failed sync`;
  } else if (failedCount > 0) {
    displayText = `${failedCount} change${failedCount === 1 ? '' : 's'} failed to sync`;
  } else if (!isOffline && pendingCount > 0) {
    displayText = isSyncing
      ? `Syncing ${pendingCount} pending change${pendingCount === 1 ? '' : 's'}…`
      : `${pendingCount} pending change${pendingCount === 1 ? '' : 's'} waiting to sync`;
  } else if (isOffline && pendingCount > 0) {
    displayText = `${formatOfflineIndicatorText(lastUpdated)} • ${pendingCount} pending`;
  }

  const handleAction = () => {
    if (corruptionInfo) {
      Alert.alert(
        'Offline Queue Recovery',
        'Some corrupted offline queue data was safely quarantined so valid records were preserved.',
        [
          { text: 'Keep Notice', style: 'cancel' },
          { text: 'Acknowledge', onPress: dismissCorruptionWarning },
        ],
      );
      return;
    }
    if (!isOffline && failedCount > 0) {
      void retryFailedOperations();
      return;
    }
    if (!isOffline && pendingCount > 0) {
      void syncNow();
      return;
    }
    (onRetry || onRefresh)?.();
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

  return (
    <View style={[styles.container, style]}>
      <View style={styles.left}>
        {failedCount > 0 || corruptionInfo || syncStatus === 'auth_required' ? (
          <AlertTriangle size={14} color={Colors.light.warning} />
        ) : (
          <CloudOff size={14} color={Colors.light.warning} />
        )}
        <Text style={styles.text}>
          {displayText}
        </Text>
      </View>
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
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.warningBg, // Amber 100
    borderColor: Colors.light.warningBg,     // Amber 200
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
    color: Colors.light.warning, // Amber 800
    fontWeight: '600',
    flexShrink: 1,
  },
  refreshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 32,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.accentBg,
  },
  refreshPressed: {
    opacity: 0.7,
  },
  refreshText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.light.warning,
  },
  spinning: {
    opacity: 0.6,
  },
});
