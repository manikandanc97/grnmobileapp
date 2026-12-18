import React, { useState } from 'react';
import { View, StyleSheet, FlatList, RefreshControl } from 'react-native';
import { Boxes, ShoppingCart, ArrowDownUp } from 'lucide-react-native';

import { MaterialItem } from '@/types/dashboard';
import { MaterialMovementRow } from '@/types/database';
import { MaterialStockSummary } from '@/services/materials';

import { AppTabs } from '@/components/ui/AppTabs';
import { SearchBar } from '@/components/ui/SearchBar';
import { CategoryFilterBar } from '@/components/ui/CategoryFilterBar';
import { ErrorState } from '@/components/ui/ErrorState';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { MaterialsListSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { SiteMaterialsTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { StockMovementModal } from '@/components/materials/StockMovementModal';
import {
  MaterialMovementCard,
  MaterialPurchaseCard,
  MaterialStockCard,
} from '@/components/materials/MaterialCards';
import {
  MaterialsEmptyState,
  renderMaterialsLoadMoreFooter,
  type MaterialTab,
} from '@/components/materials/MaterialsEmptyAndFooter';
import { parseAppError } from '@/lib/errorHandler';
import { Colors, LayoutTokens, Spacing } from '@/constants/theme';

export type { MaterialTab };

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

  const clearFilters = () => {
    onChangeSearchQuery('');
    onChangeCategory('All');
  };

  const renderEmpty = (tab: MaterialTab) => (
    <MaterialsEmptyState
      tab={tab}
      hasFilters={hasFilters}
      searchQuery={searchQuery}
      siteName={siteName}
      onClearFilters={clearFilters}
      onClearSearch={() => onChangeSearchQuery('')}
    />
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
          renderEmpty('stock')
        ) : (
          <View style={styles.embeddedList}>
            {stockList.map((item) => (
              <MaterialStockCard
                key={item.key}
                item={item}
                isSiteReadOnly={isSiteReadOnly}
                onPressLogUsage={setMovementTarget}
              />
            ))}
          </View>
        );
      }

      if (activeTab === 'history') {
        return (
          <View style={styles.embeddedList}>
            {filteredPurchases.length === 0
              ? renderEmpty('history')
              : filteredPurchases.map((item) => (
                  <MaterialPurchaseCard
                    key={item.id}
                    item={item}
                    isSiteReadOnly={isSiteReadOnly}
                    onEdit={onEditPurchase}
                    onDelete={onDeletePurchase}
                  />
                ))}
            {renderMaterialsLoadMoreFooter({
              embedded,
              activeTab,
              hasMore: hasMorePurchases,
              loadingMore: loadingMorePurchases,
              loadMoreError: loadMorePurchasesError,
              onLoadMore: onLoadMorePurchases,
              label: 'Load More Purchases',
            })}
          </View>
        );
      }

      if (movementsLoading && movements.length === 0) {
        return <SiteMaterialsTabSkeleton subTab="history" />;
      }

      return (
        <View style={styles.embeddedList}>
          {movements.length === 0
            ? renderEmpty('movements')
            : movements.map((item) => <MaterialMovementCard key={item.id} item={item} />)}
          {renderMaterialsLoadMoreFooter({
            embedded,
            activeTab,
            hasMore: hasMoreMovements,
            loadingMore: loadingMoreMovements,
            loadMoreError: loadMoreMovementsError,
            onLoadMore: onLoadMoreMovements,
            label: 'Load More Movements',
          })}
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
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
          renderItem={({ item }) => (
            <MaterialStockCard
              item={item}
              isSiteReadOnly={isSiteReadOnly}
              onPressLogUsage={setMovementTarget}
            />
          )}
          ListEmptyComponent={renderEmpty('stock')}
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
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
          renderItem={({ item }) => (
            <MaterialPurchaseCard
              item={item}
              isSiteReadOnly={isSiteReadOnly}
              onEdit={onEditPurchase}
              onDelete={onDeletePurchase}
            />
          )}
          onEndReached={() => {
            if (hasMorePurchases && !loadingMorePurchases && !loadMorePurchasesError) {
              onLoadMorePurchases?.();
            }
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={renderMaterialsLoadMoreFooter({
            embedded,
            activeTab,
            hasMore: hasMorePurchases,
            loadingMore: loadingMorePurchases,
            loadMoreError: loadMorePurchasesError,
            onLoadMore: onLoadMorePurchases,
            label: 'Load More Purchases',
          })}
          ListEmptyComponent={renderEmpty('history')}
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
            <RefreshControl refreshing={refreshing || movementsLoading} onRefresh={onRefresh} />
          ) : undefined
        }
        renderItem={({ item }) => <MaterialMovementCard item={item} />}
        onEndReached={() => {
          if (hasMoreMovements && !loadingMoreMovements && !loadMoreMovementsError) {
            onLoadMoreMovements?.();
          }
        }}
        onEndReachedThreshold={0.4}
        ListFooterComponent={renderMaterialsLoadMoreFooter({
          embedded,
          activeTab,
          hasMore: hasMoreMovements,
          loadingMore: loadingMoreMovements,
          loadMoreError: loadMoreMovementsError,
          onLoadMore: onLoadMoreMovements,
          label: 'Load More Movements',
        })}
        ListEmptyComponent={
          movementsLoading ? (
            <MaterialsListSkeleton tab="history" count={4} />
          ) : (
            renderEmpty('movements')
          )
        }
      />
    );
  };

  return (
    <View style={embedded ? styles.embeddedContainer : styles.standaloneContainer}>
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
});
