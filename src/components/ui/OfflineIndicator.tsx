import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { CloudOff, RefreshCw } from 'lucide-react-native';
import { Typography, Radius , Colors } from '@/constants/theme';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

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
  if (!isOffline) return null;

  const handleAction = onRetry || onRefresh;
  return (
    <View style={[styles.container, style]}>
      <View style={styles.left}>
        <CloudOff size={14} color={Colors.light.warning} />
        <Text style={styles.text}>
          {formatOfflineIndicatorText(lastUpdated)}
        </Text>
      </View>
      {handleAction && (
        <Pressable
          onPress={handleAction}
          disabled={isRefreshing}
          style={({ pressed }) => [styles.refreshButton, pressed && styles.refreshPressed]}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Retry syncing"
        >
          <RefreshCw
            size={12}
            color={Colors.light.warning}
            style={isRefreshing ? styles.spinning : undefined}
          />
          <Text style={styles.refreshText}>{isRefreshing ? 'Retrying…' : 'Retry'}</Text>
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
