import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ArrowDownUp, Boxes, ShoppingCart } from 'lucide-react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { MaterialCardSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { Colors, IconSizes, Spacing, Typography } from '@/constants/theme';
export type MaterialTab = 'stock' | 'history' | 'movements';

export function MaterialsEmptyState({
  tab,
  hasFilters,
  searchQuery,
  siteName,
  onClearFilters,
  onClearSearch,
}: {
  tab: MaterialTab;
  hasFilters: boolean;
  searchQuery: string;
  siteName?: string;
  onClearFilters: () => void;
  onClearSearch: () => void;
}) {
  if (tab === 'stock') {
    return (
      <EmptyState
        icon={<Boxes size={44} color={Colors.light.textMuted} strokeWidth={2} />}
        title={hasFilters ? 'No matching stock' : 'No stock items'}
        description={
          hasFilters
            ? 'Try adjusting your search or category filter.'
            : siteName
              ? `Record your first material purchase for ${siteName}.`
              : 'Add a material purchase to start tracking site stock.'
        }
        actionLabel={hasFilters ? 'Clear Filters' : undefined}
        onAction={hasFilters ? onClearFilters : undefined}
      />
    );
  }
  if (tab === 'history') {
    return (
      <EmptyState
        icon={<ShoppingCart size={44} color={Colors.light.textMuted} strokeWidth={2} />}
        title={hasFilters ? 'No matching purchases' : 'No purchases found'}
        description={
          hasFilters
            ? 'Try adjusting your search or category filter.'
            : siteName
              ? `Record a material purchase for ${siteName}.`
              : 'Record a material purchase for this site.'
        }
        actionLabel={hasFilters ? 'Clear Filters' : undefined}
        onAction={hasFilters ? onClearFilters : undefined}
      />
    );
  }
  const hasSearch = Boolean(searchQuery.trim());
  return (
    <EmptyState
      icon={<ArrowDownUp size={44} color={Colors.light.textMuted} strokeWidth={2} />}
      title={hasSearch ? 'No matching movements' : 'No movement history'}
      description={
        hasSearch
          ? 'Try adjusting your search query.'
          : 'Log material usage, returns, or adjustments from the Stock tab.'
      }
      actionLabel={hasSearch ? 'Clear Search' : undefined}
      onAction={hasSearch ? onClearSearch : undefined}
    />
  );
}

export function renderMaterialsLoadMoreFooter(params: {
  embedded: boolean;
  activeTab: MaterialTab;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMoreError?: string | null;
  onLoadMore?: () => void;
  label: string;
}) {
  const { embedded, activeTab, hasMore, loadingMore, loadMoreError, onLoadMore, label } = params;

  if (embedded) {
    if (!((hasMore || loadingMore || loadMoreError) && onLoadMore)) return undefined;
    return (
      <View style={styles.loadMoreWrap}>
        {loadMoreError ? <Text style={styles.loadMoreError}>{loadMoreError}</Text> : null}
        <Button
          title={loadingMore ? 'Loading...' : loadMoreError ? 'Retry Load More' : label}
          variant="outline"
          icon={
            loadMoreError && !loadingMore ? (
              <AppIcon name="refresh" size={IconSizes.sm} tone="brand" />
            ) : undefined
          }
          disabled={Boolean(loadingMore)}
          onPress={onLoadMore}
        />
      </View>
    );
  }

  if (loadingMore) {
    return (
      <View style={{ paddingVertical: Spacing.sm, gap: Spacing.sm }}>
        <MaterialCardSkeleton tab={activeTab === 'stock' ? 'stock' : 'history'} />
      </View>
    );
  }
  if (loadMoreError && onLoadMore) {
    return (
      <View style={styles.loadMoreWrap}>
        <Text style={styles.loadMoreError}>{loadMoreError}</Text>
        <Button
          title="Retry"
          variant="secondary"
          size="compact"
          icon={<AppIcon name="refresh" size={IconSizes.xs} tone="default" />}
          onPress={onLoadMore}
          accessibilityLabel={`Retry ${label}`}
        />
      </View>
    );
  }
  return undefined;
}

const styles = StyleSheet.create({
  loadMoreWrap: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    gap: Spacing.xs + 2,
  },
  loadMoreError: {
    ...Typography.caption,
    color: Colors.light.error,
  },
});
