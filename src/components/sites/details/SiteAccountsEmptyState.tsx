import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Text } from '@/components/primitives/text';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';

interface SiteAccountsEmptyStateProps {
  error: string | null;
  hasActiveFilters: boolean;
  siteName: string;
  onRetry: () => void;
  onResetFilters: () => void;
}

export function SiteAccountsEmptyState({
  error,
  hasActiveFilters,
  siteName,
  onRetry,
  onResetFilters,
}: SiteAccountsEmptyStateProps) {
  if (error) {
    return (
      <View className="mt-smd bg-surface rounded-card border border-border p-sm">
        <ErrorState
          title="Unable to load accounts"
          message={error}
          onRetry={onRetry}
          retryLabel="Retry"
        />
      </View>
    );
  }

  if (hasActiveFilters) {
    return (
      <View className="mt-smd bg-surface rounded-card border border-border p-sm">
        <EmptyState
          icon={<AppIcon name="searchEmpty" size={IconSizes.xl} tone="muted" />}
          title="No matching transactions"
          description="No entries match your search or selected filters. Try adjusting or resetting filters."
          actionLabel="Reset Filters"
          onAction={onResetFilters}
        />
      </View>
    );
  }

  return (
    <View className="mt-smd flex-row items-center gap-smd bg-surface rounded-card border border-border px-md py-smd">
      <View className="w-9 h-9 rounded-md bg-brand-bg items-center justify-center shrink-0">
        <AppIcon name="segmentAllEntries" size={IconSizes.md} tone="brand" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-body font-semibold text-foreground">
          No account entries yet
        </Text>
        <Text className="text-caption text-foreground-secondary">
          Use Add Receipt or Add Expense below to record {siteName} entries.
        </Text>
      </View>
    </View>
  );
}
