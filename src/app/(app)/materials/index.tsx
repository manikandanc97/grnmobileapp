import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ShoppingCart } from 'lucide-react-native';
import { safePush, removeRouteFromHistory } from '@/lib/navigationHistory';

import { MaterialItem } from '@/types/dashboard';
import { useSites } from '@/hooks/useSites';
import { useMaterials } from '@/hooks/useMaterials';
import { useMaterialMovements } from '@/hooks/useMaterialMovements';
import { useMasterData, mergeUniqueCategories, normalizeCategoryName } from '@/hooks/useMasterData';
import {
  softDeleteMaterial,
  computeSiteStockSummary,
} from '@/services/materials';

import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { Button } from '@/components/ui/Button';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { MaterialsModuleContent, MaterialTab } from '@/components/materials/MaterialsModuleContent';
import { Colors, LayoutTokens, Spacing } from '@/constants/theme';

export default function MaterialsScreen() {
  const params = useLocalSearchParams<{ siteId?: string }>();
  const { sites, loading: sitesLoading } = useSites();
  const [userSiteSelection, setUserSiteSelection] = useState<{ routeSiteId?: string; siteId: string } | null>(null);
  const userSiteId =
    userSiteSelection && userSiteSelection.routeSiteId === params.siteId
      ? userSiteSelection.siteId
      : '';
  const setUserSiteId = useCallback(
    (siteId: string) => setUserSiteSelection({ routeSiteId: params.siteId, siteId }),
    [params.siteId],
  );
  const selectedSiteId = useMemo(() => {
    if (userSiteId) return userSiteId;
    if (params.siteId) return params.siteId;
    const firstActive = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return firstActive?.id || sites[0]?.id || '';
  }, [userSiteId, params.siteId, sites]);

  const selectedSite = useMemo(
    () => sites.find((s) => s.id === selectedSiteId),
    [sites, selectedSiteId],
  );
  const isSiteReadOnly = selectedSite?.status === 'Completed';

  const [activeTab, setActiveTab] = useState<MaterialTab>('stock');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [searchQuery]);
  const { categories } = useMasterData();
  const [activeCategory, setActiveCategory] = useState<string>('All');

  const {
    materials,
    loading: materialsLoading,
    loadingMore,
    loadMoreError,
    hasMore,
    refreshing,
    error,
    isOffline,
    lastUpdated,
    onRefresh,
    refetch,
    loadMore,
  } = useMaterials(selectedSiteId || undefined, {
    enabled: Boolean(selectedSiteId),
    paginated: activeTab === 'history',
    pageSize: 20,
    category: activeTab === 'history' ? activeCategory : undefined,
    searchQuery: activeTab === 'history' ? debouncedSearchQuery : undefined,
  });

  const [knownCategories, setKnownCategories] = useState<string[]>([]);
  useEffect(() => {
    if (materials.length === 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKnownCategories((prev) => mergeUniqueCategories(prev, materials.map((m) => m.category)));
  }, [materials]);
  const allCategories = useMemo(
    () => ['All', ...mergeUniqueCategories(categories, knownCategories)],
    [categories, knownCategories],
  );
  const loading = (!selectedSiteId && sitesLoading) || materialsLoading;

  const {
    movements,
    pagedMovements,
    movementsLoading,
    loadingMoreMovements,
    loadMoreMovementsError,
    hasMoreMovements,
    loadMovements,
    loadPagedMovements,
    loadMoreMovements,
  } = useMaterialMovements({
    siteId: selectedSiteId || undefined,
    searchQuery: debouncedSearchQuery,
    loadPaged: activeTab === 'movements',
  });

  const handleRefreshAll = async () => {
    await Promise.all([
      onRefresh(),
      loadMovements(),
      activeTab === 'movements' ? loadPagedMovements() : Promise.resolve(),
    ]);
  };

  const stockList = useMemo(() => {
    const computed = computeSiteStockSummary(materials, movements);
    const q = searchQuery.trim().toLowerCase();
    const activeCatKey = normalizeCategoryName(activeCategory).toLowerCase();
    return computed.filter((item) => {
      const matchesCat =
        activeCategory === 'All' ||
        normalizeCategoryName(item.category).toLowerCase() === activeCatKey;
      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [materials, movements, searchQuery, activeCategory]);

  const filteredPurchases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const activeCatKey = normalizeCategoryName(activeCategory).toLowerCase();
    return materials.filter((m) => {
      const matchesCat =
        activeCategory === 'All' ||
        normalizeCategoryName(m.category).toLowerCase() === activeCatKey;
      const matchesSearch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        (m.supplier || '').toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [materials, searchQuery, activeCategory]);

  // Delete Purchase State
  const [materialToDelete, setMaterialToDelete] = useState<MaterialItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [showDeleteSuccess, setShowDeleteSuccess] = useState(false);
  const [deletedMaterialName, setDeletedMaterialName] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleConfirmDelete = async () => {
    if (!materialToDelete || deletingRef.current || isDeleting) return;
    deletingRef.current = true;
    setIsDeleting(true);
    const matId = materialToDelete.id;
    const name = materialToDelete.name;
    try {
      await softDeleteMaterial(matId);
      removeRouteFromHistory(`/(app)/materials/${matId}`);
      setIsDeleting(false);
      setMaterialToDelete(null);
      setDeletedMaterialName(name);
      setShowDeleteSuccess(true);
    } catch (err) {
      setIsDeleting(false);
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete material.');
    } finally {
      deletingRef.current = false;
    }
  };

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Materials"
        subtitle="Stock, Purchases & Movements"
        showBack
        showSearch
      />

      <View style={styles.topControls}>
        <SiteSelectorBar
          sites={sites}
          selectedSiteId={selectedSiteId}
          onSelectSite={setUserSiteId}
        />
      </View>

      <OfflineIndicator
        lastUpdated={lastUpdated}
        onRetry={handleRefreshAll}
        style={styles.offlineIndicator}
      />

      <MaterialsModuleContent
        siteName={selectedSite?.name}
        isSiteReadOnly={isSiteReadOnly}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        searchQuery={searchQuery}
        onChangeSearchQuery={setSearchQuery}
        categories={allCategories}
        activeCategory={activeCategory}
        onChangeCategory={setActiveCategory}
        stockList={stockList}
        filteredPurchases={filteredPurchases}
        movements={pagedMovements}
        loading={loading}
        movementsLoading={movementsLoading}
        refreshing={refreshing}
        onRefresh={() => void handleRefreshAll()}
        error={error}
        isOffline={isOffline}
        onRetry={refetch}
        hasMorePurchases={hasMore}
        loadingMorePurchases={loadingMore}
        loadMorePurchasesError={loadMoreError}
        onLoadMorePurchases={() => void loadMore()}
        hasMoreMovements={hasMoreMovements}
        loadingMoreMovements={loadingMoreMovements}
        loadMoreMovementsError={loadMoreMovementsError}
        onLoadMoreMovements={() => void loadMoreMovements()}
        onEditPurchase={(item) =>
          safePush(router, { pathname: '/(app)/materials/edit', params: { id: item.id } })
        }
        onDeletePurchase={setMaterialToDelete}
        onMovementSaved={async () => {
          await Promise.all([
            loadMovements(),
            activeTab === 'movements' ? loadPagedMovements() : Promise.resolve(),
          ]);
        }}
      />

      {Boolean(selectedSiteId) && !isSiteReadOnly && (
        <BottomActionBar aboveTabBar>
          <Button
            title="Add Purchase"
            onPress={() =>
              safePush(router, {
                pathname: '/(app)/materials/add',
                params: { siteId: selectedSiteId },
              })
            }
            icon={<ShoppingCart size={16} color={Colors.light.onPrimary} strokeWidth={2} />}
            style={{ flex: 1 }}
          />
        </BottomActionBar>
      )}

      <ConfirmDeleteDialog
        visible={!!materialToDelete}
        title="Delete Purchase?"
        message={
          materialToDelete
            ? `Delete "${materialToDelete.name}" (${materialToDelete.quantity} ${materialToDelete.unit})?`
            : ''
        }
        confirmText="Delete"
        loading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!isDeleting) setMaterialToDelete(null);
        }}
      />
      <SuccessDialog
        visible={showDeleteSuccess}
        title="Purchase Deleted"
        message={`"${deletedMaterialName || 'Material'}" has been removed.`}
        buttonText="Done"
        onClose={() => setShowDeleteSuccess(false)}
      />
      <ErrorDialog
        visible={!!deleteError}
        title="Delete Failed"
        message={deleteError ?? 'Could not delete purchase.'}
        onClose={() => setDeleteError(null)}
      />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  topControls: {
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
    backgroundColor: Colors.light.background,
  },
  offlineIndicator: {
    marginHorizontal: LayoutTokens.screenHorizontal,
    marginBottom: Spacing.xs,
  },
});
