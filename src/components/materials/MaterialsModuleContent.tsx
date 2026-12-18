import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  FlatList,
  RefreshControl,
} from 'react-native';
import { Boxes, ShoppingCart, ArrowDownUp } from 'lucide-react-native';

import { MaterialItem } from '@/types/dashboard';
import { MaterialMovementRow } from '@/types/database';
import { MaterialStockSummary } from '@/services/materials';

import { AppTabs } from '@/components/ui/AppTabs';
import { SearchBar } from '@/components/ui/SearchBar';
import { CategoryFilterBar } from '@/components/ui/CategoryFilterBar';
import { EntityActionMenu } from '@/components/actions/EntityActionMenu';
import { Money } from '@/components/ui/Money';
import { formatCurrency } from '@/lib/finance';
import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { MaterialCardSkeleton, MaterialsListSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { SiteMaterialsTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { StockMovementModal } from '@/components/materials/StockMovementModal';
import { parseAppError } from '@/lib/errorHandler';
import {
  CardTokens,
  Colors,
  IconSizes,
  LayoutTokens,
  Radius,
  Shadows,
  Spacing,
  TouchTargets,
  Typography,
} from '@/constants/theme';

export type MaterialTab = 'stock' | 'history' | 'movements';

export interface MaterialsModuleContentProps {
  siteName?: string;
  isSiteReadOnly?: boolean;
  embedded?: boolean;
  activeTab: MaterialTab;
  onChangeTab: (tab: MaterialTab) => void;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  categories: string[];
  activeCategory: string;
  onChangeCategory: (category: string) => void;
  stockList: MaterialStockSummary[];
  filteredPurchases: MaterialItem[];
  movements: MaterialMovementRow[];
  loading: boolean;
  movementsLoading?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  error?: unknown;
  isOffline?: boolean;
  onRetry?: () => void;
  hasMorePurchases?: boolean;
  loadingMorePurchases?: boolean;
  loadMorePurchasesError?: string | null;
  onLoadMorePurchases?: () => void;
  hasMoreMovements?: boolean;
  loadingMoreMovements?: boolean;
  loadMoreMovementsError?: string | null;
  onLoadMoreMovements?: () => void;
  onEditPurchase: (mat: MaterialItem) => void;
  onDeletePurchase: (mat: MaterialItem) => void;
  onMovementSaved: () => void | Promise<void>;
}

/**
 * Shared Materials module UI used by both Standalone Materials and Site Details -> Materials.
 * Enforces identical tabs (Stock, Purchases, Movements), search, category filters, cards,
 * stock movement actions, empty/loading/error states, and pagination controls.
 */
export function MaterialsModuleContent({
  siteName,
  isSiteReadOnly = false,
  embedded = false,
  activeTab,
  onChangeTab,
  searchQuery,
  onChangeSearchQuery,
  categories,
  activeCategory,
  onChangeCategory,
  stockList,
  filteredPurchases,
  movements,
  loading,
  movementsLoading = false,
  refreshing = false,
  onRefresh,
  error,
  isOffline = false,
  onRetry,
  hasMorePurchases,
  loadingMorePurchases,
  loadMorePurchasesError,
  onLoadMorePurchases,
  hasMoreMovements,
  loadingMoreMovements,
  loadMoreMovementsError,
  onLoadMoreMovements,
  onEditPurchase,
  onDeletePurchase,
  onMovementSaved,
}: MaterialsModuleContentProps) {
  const [movementTarget, setMovementTarget] = useState<MaterialStockSummary | null>(null);

  const hasFilters = Boolean(searchQuery.trim() || activeCategory !== 'All');

  const renderStockCard = (item: MaterialStockSummary) => (
    <View key={item.key} style={styles.card}>
      <View style={styles.cardRow}>
        <View style={styles.cardInfo}>
          <Text style={styles.cardTitle} numberOfLines={2}>
            {item.name}
          </Text>
          <Text style={styles.cardSub} numberOfLines={1}>
            {item.category}
          </Text>
        </View>
        <View style={styles.stockBadge}>
          <Text style={styles.stockQty}>
            {item.availableQuantity} {item.unit}
          </Text>
          <Text style={styles.stockLabel}>Available</Text>
        </View>
      </View>
      <View style={styles.stockMetaRow}>
        <Text style={styles.metaText}>
          Purchased: {item.totalPurchased} {item.unit}
        </Text>
        <Text style={styles.metaText}>
          Used: {item.totalUsed} {item.unit}
        </Text>
        {!isSiteReadOnly && (
          <Pressable
            testID={`log-usage-btn-${item.name}`}
            accessibilityRole="button"
            accessibilityLabel={`Log Usage for ${item.name}`}
            onPress={() => setMovementTarget(item)}
            style={({ pressed }) => [styles.adjustBtn, pressed && styles.pressed]}
          >
            <ArrowDownUp size={13} color={Colors.light.brand} strokeWidth={2} />
            <Text style={styles.adjustBtnText}>Log Usage</Text>
          </Pressable>
        )}
      </View>
    </View>
  );

  const renderPurchaseCard = (item: MaterialItem) => (
    <Pressable
      key={item.id}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={() => {
        if (!isSiteReadOnly) onEditPurchase(item);
      }}
    >
      <View style={styles.cardRow}>
        <View style={styles.cardInfo}>
          <Text style={styles.cardTitle} numberOfLines={2}>
            {item.name}
          </Text>
          <Text style={styles.cardSub}>
            {item.purchaseDate || item.lastUpdated} • {item.quantity} {item.unit} @ {formatCurrency(item.unitPrice)}
          </Text>
          {item.supplier ? (
            <Text style={styles.supplierText} numberOfLines={1}>
              Supplier: {item.supplier}
            </Text>
          ) : null}
        </View>
        <View style={styles.rightCol}>
          <Money amount={item.totalCost} style={styles.totalCost} />
          {!isSiteReadOnly && (
            <EntityActionMenu
              title={item.name}
              subtitle={`${item.quantity} ${item.unit}`}
              editLabel="Edit Purchase"
              deleteLabel="Delete Purchase"
              onEdit={() => onEditPurchase(item)}
              onDelete={() => onDeletePurchase(item)}
            />
          )}
        </View>
      </View>
    </Pressable>
  );

  const renderMovementCard = (item: MaterialMovementRow) => (
    <View key={item.id} style={styles.card}>
      <View style={styles.cardRow}>
        <View style={styles.cardInfo}>
          <Text style={styles.cardTitle} numberOfLines={2}>
            {item.material_name}
          </Text>
          <Text style={styles.cardSub}>
            {item.movement_date} • {item.movement_type}
          </Text>
          {item.remarks ? <Text style={styles.metaText}>{item.remarks}</Text> : null}
        </View>
        <View style={styles.stockBadge}>
          <Text style={styles.stockQty}>
            {item.quantity > 0 && item.movement_type === 'ADJUSTMENT'
              ? `+${item.quantity}`
              : item.quantity}{' '}
            {item.unit}
          </Text>
          <Text style={styles.stockLabel}>{item.movement_type}</Text>
        </View>
      </View>
    </View>
  );

  const renderEmptyState = (tab: MaterialTab) => {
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
          onAction={
            hasFilters
              ? () => {
                  onChangeSearchQuery('');
                  onChangeCategory('All');
                }
              : undefined
          }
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
          onAction={
            hasFilters
              ? () => {
                  onChangeSearchQuery('');
                  onChangeCategory('All');
                }
              : undefined
          }
        />
      );
    }
    return (
      <EmptyState
        icon={<ArrowDownUp size={44} color={Colors.light.textMuted} strokeWidth={2} />}
        title={searchQuery.trim() ? 'No matching movements' : 'No movement history'}
        description={
          searchQuery.trim()
            ? 'Try adjusting your search query.'
            : 'Log material usage, returns, or adjustments from the Stock tab.'
        }
        actionLabel={searchQuery.trim() ? 'Clear Search' : undefined}
        onAction={searchQuery.trim() ? () => onChangeSearchQuery('') : undefined}
      />
    );
  };

  const renderLoadMoreFooter = (
    hasMore?: boolean,
    loadingMore?: boolean,
    loadMoreError?: string | null,
    onLoadMore?: () => void,
    label = 'Load More',
  ) => {
    if (embedded) {
      if (!((hasMore || loadingMore || loadMoreError) && onLoadMore)) return undefined;
      return (
        <View style={styles.loadMoreWrap}>
          {loadMoreError ? <Text style={styles.loadMoreError}>{loadMoreError}</Text> : null}
          <Button
            title={
              loadingMore
                ? 'Loading...'
                : loadMoreError
                  ? 'Retry Load More'
                  : label
            }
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
  };

  const renderControls = () => (
    <>
      <AppTabs
        tabs={[
          {
            key: 'stock',
            label: `Stock (${stockList.length})`,
            icon: (active) => (
              <Boxes
                size={14}
                color={active ? Colors.light.brand : Colors.light.textSecondary}
                strokeWidth={2}
              />
            ),
          },
          {
            key: 'history',
            label: `Purchases (${filteredPurchases.length})`,
            icon: (active) => (
              <ShoppingCart
                size={14}
                color={active ? Colors.light.brand : Colors.light.textSecondary}
                strokeWidth={2}
              />
            ),
          },
          {
            key: 'movements',
            label: 'Movements',
            icon: (active) => (
              <ArrowDownUp
                size={14}
                color={active ? Colors.light.brand : Colors.light.textSecondary}
                strokeWidth={2}
              />
            ),
          },
        ]}
        activeKey={activeTab}
        onSelect={onChangeTab}
        variant="adaptive"
        style={embedded ? styles.embeddedEdgeBleed : undefined}
      />

      <View style={[styles.filterControls, embedded && styles.filterControlsEmbedded]}>
        <View style={embedded ? undefined : styles.searchWrapStandalone}>
          <SearchBar
            value={searchQuery}
            onChangeText={onChangeSearchQuery}
            onClear={() => onChangeSearchQuery('')}
            placeholder={
              activeTab === 'movements'
                ? 'Search material, type, or notes...'
                : 'Search material or supplier...'
            }
          />
        </View>

        {activeTab !== 'movements' && (
          <CategoryFilterBar
            categories={categories}
            selectedCategory={activeCategory}
            onSelectCategory={onChangeCategory}
            contentContainerStyle={embedded ? styles.embeddedCategoryList : undefined}
          />
        )}
      </View>
    </>
  );

  const renderBody = () => {
    const isInitialLoading =
      loading &&
      !refreshing &&
      stockList.length === 0 &&
      filteredPurchases.length === 0;

    if (isInitialLoading) {
      return embedded ? (
        <SiteMaterialsTabSkeleton subTab={activeTab === 'stock' ? 'stock' : 'history'} />
      ) : (
        <MaterialsListSkeleton tab={activeTab === 'stock' ? 'stock' : 'history'} count={4} />
      );
    }

    if (error && stockList.length === 0 && filteredPurchases.length === 0) {
      const parsed = parseAppError(error);
      if (parsed.isNetworkError || isOffline) {
        return <NoInternetScreen onRetry={onRetry} />;
      }
      return <ErrorState title={parsed.title} message={parsed.message} onRetry={onRetry} />;
    }

    if (embedded) {
      if (activeTab === 'stock') {
        return stockList.length === 0 ? (
          renderEmptyState('stock')
        ) : (
          <View style={styles.embeddedList}>{stockList.map(renderStockCard)}</View>
        );
      }

      if (activeTab === 'history') {
        return (
          <View style={styles.embeddedList}>
            {filteredPurchases.length === 0
              ? renderEmptyState('history')
              : filteredPurchases.map(renderPurchaseCard)}
            {renderLoadMoreFooter(
              hasMorePurchases,
              loadingMorePurchases,
              loadMorePurchasesError,
              onLoadMorePurchases,
              'Load More Purchases',
            )}
          </View>
        );
      }

      if (movementsLoading && movements.length === 0) {
        return <SiteMaterialsTabSkeleton subTab="history" />;
      }

      return (
        <View style={styles.embeddedList}>
          {movements.length === 0
            ? renderEmptyState('movements')
            : movements.map(renderMovementCard)}
          {renderLoadMoreFooter(
            hasMoreMovements,
            loadingMoreMovements,
            loadMoreMovementsError,
            onLoadMoreMovements,
            'Load More Movements',
          )}
        </View>
      );
    }

    if (activeTab === 'stock') {
      return (
        <FlatList
          data={stockList}
          keyExtractor={(item) => item.key}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={7}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.listContent}
          refreshControl={
            onRefresh ? (
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
            ) : undefined
          }
          renderItem={({ item }) => renderStockCard(item)}
          ListEmptyComponent={renderEmptyState('stock')}
        />
      );
    }

    if (activeTab === 'history') {
      return (
        <FlatList
          data={filteredPurchases}
          keyExtractor={(item) => item.id}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={7}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.listContent}
          refreshControl={
            onRefresh ? (
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
            ) : undefined
          }
          renderItem={({ item }) => renderPurchaseCard(item)}
          onEndReached={() => {
            if (hasMorePurchases && !loadingMorePurchases && !loadMorePurchasesError) {
              onLoadMorePurchases?.();
            }
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={renderLoadMoreFooter(
            hasMorePurchases,
            loadingMorePurchases,
            loadMorePurchasesError,
            onLoadMorePurchases,
            'Load More Purchases',
          )}
          ListEmptyComponent={renderEmptyState('history')}
        />
      );
    }

    return (
      <FlatList
        data={movements}
        keyExtractor={(item) => item.id}
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={7}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.listContent}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing || movementsLoading}
              onRefresh={onRefresh}
            />
          ) : undefined
        }
        renderItem={({ item }) => renderMovementCard(item)}
        onEndReached={() => {
          if (hasMoreMovements && !loadingMoreMovements && !loadMoreMovementsError) {
            onLoadMoreMovements?.();
          }
        }}
        onEndReachedThreshold={0.4}
        ListFooterComponent={renderLoadMoreFooter(
          hasMoreMovements,
          loadingMoreMovements,
          loadMoreMovementsError,
          onLoadMoreMovements,
          'Load More Movements',
        )}
        ListEmptyComponent={
          movementsLoading ? (
            <MaterialsListSkeleton tab="history" count={4} />
          ) : (
            renderEmptyState('movements')
          )
        }
      />
    );
  };

  return (
    <View style={embedded ? styles.embeddedContainer : styles.standaloneContainer}>
      {renderControls()}
      {renderBody()}
      <StockMovementModal
        target={movementTarget}
        onClose={() => setMovementTarget(null)}
        onSaved={onMovementSaved}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  standaloneContainer: {
    flex: 1,
  },
  embeddedContainer: {
    gap: Spacing.md,
  },
  embeddedEdgeBleed: {
    marginHorizontal: -LayoutTokens.screenHorizontal,
    marginTop: -Spacing.md,
  },
  filterControls: {
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
    gap: Spacing.xs,
  },
  filterControlsEmbedded: {
    paddingTop: 0,
    paddingBottom: 0,
  },
  searchWrapStandalone: {
    paddingHorizontal: LayoutTokens.screenHorizontal,
  },
  embeddedCategoryList: {
    paddingHorizontal: 0,
  },
  listContent: {
    padding: LayoutTokens.screenHorizontal,
    gap: LayoutTokens.cardGap,
    paddingBottom: Spacing.xl,
  },
  embeddedList: {
    gap: LayoutTokens.cardGap,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: CardTokens.borderRadius,
    padding: CardTokens.padding,
    borderWidth: CardTokens.borderWidth,
    borderColor: Colors.light.border,
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  cardPressed: {
    backgroundColor: Colors.light.surfaceMuted,
  },
  pressed: {
    opacity: 0.78,
  },
  cardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.smd,
  },
  cardInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  cardTitle: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  cardSub: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  supplierText: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  stockBadge: {
    alignItems: 'flex-end',
    backgroundColor: Colors.light.selectedBg,
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.xs + 2,
    borderRadius: Radius.md,
  },
  stockQty: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  stockLabel: {
    ...Typography.caption,
    fontSize: 10,
    color: Colors.light.textSecondary,
    textTransform: 'uppercase',
  },
  stockMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
    paddingTop: Spacing.sm,
  },
  metaText: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  adjustBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: TouchTargets.min,
    paddingHorizontal: Spacing.smd,
    paddingVertical: Spacing.xs + 2,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.selectedBg,
  },
  adjustBtnText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: Spacing.xs,
  },
  totalCost: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  loadMoreWrap: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    gap: Spacing.xs + 2,
  },
  loadMoreError: {
    ...Typography.caption,
    color: Colors.light.error,
  },
  footerSpinner: {
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
});
