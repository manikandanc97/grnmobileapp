import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  FlatList,
  RefreshControl,
  Modal,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  Plus,
  Boxes,
  ShoppingCart,
  ArrowDownUp,
  X,
} from 'lucide-react-native';

import { MaterialItem } from '@/types/dashboard';
import { MaterialMovementRow } from '@/types/database';
import { useSites } from '@/hooks/useSites';
import { useMaterials } from '@/hooks/useMaterials';
import { useMasterData, mergeUniqueCategories, normalizeCategoryName } from '@/hooks/useMasterData';
import {
  softDeleteMaterial,
  getMaterialMovements,
  recordMaterialMovement,
  computeSiteStockSummary,
  MaterialStockSummary,
} from '@/services/materials';

import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { EntityActionMenu } from '@/components/actions/EntityActionMenu';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { Money } from '@/components/ui/Money';
import { Button } from '@/components/ui/Button';
import { SearchBar } from '@/components/ui/SearchBar';
import { MaterialsListSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { Colors, Spacing, Typography, Radius, Shadows } from '@/constants/theme';

type MaterialTab = 'stock' | 'history';

export default function MaterialsScreen() {
  const params = useLocalSearchParams<{ siteId?: string }>();
  const { sites, loading: sitesLoading } = useSites();
  const [userSiteId, setUserSiteId] = useState<string>('');
  const selectedSiteId = useMemo(() => {
    if (userSiteId) return userSiteId;
    if (params.siteId) return params.siteId;
    const firstActive = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return firstActive?.id || sites[0]?.id || '';
  }, [userSiteId, params.siteId, sites]);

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
    isCached,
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
  const allCategories = useMemo(
    () => ['All', ...mergeUniqueCategories(categories, materials.map((m) => m.category))],
    [categories, materials]
  );
  const loading = (!selectedSiteId && sitesLoading) || materialsLoading;

  const [movements, setMovements] = useState<MaterialMovementRow[]>([]);
  const movementsRequestIdRef = useRef(0);
  const activeMovementSiteRef = useRef(selectedSiteId);

  const loadMovements = useCallback(async () => {
    const targetSiteId = selectedSiteId;
    if (!targetSiteId) {
      setMovements([]);
      return;
    }
    const myRequestId = ++movementsRequestIdRef.current;
    const mv = await getMaterialMovements(targetSiteId);
    if (
      movementsRequestIdRef.current !== myRequestId ||
      activeMovementSiteRef.current !== targetSiteId
    ) {
      return;
    }
    setMovements(mv);
  }, [selectedSiteId]);

  useEffect(() => {
    activeMovementSiteRef.current = selectedSiteId;
    movementsRequestIdRef.current += 1;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMovements([]);
    void loadMovements();
  }, [selectedSiteId, loadMovements]);

  const handleRefreshAll = async () => {
    await Promise.all([onRefresh(), loadMovements()]);
  };

  // Stock summary computed from purchases minus usage/movements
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

  // Usage / Adjustment Modal State
  const [movementTarget, setMovementTarget] = useState<MaterialStockSummary | null>(null);
  const [movementModalKey, setMovementModalKey] = useState(0);
  const [movementType, setMovementType] = useState<'USAGE' | 'RETURN' | 'ADJUSTMENT'>('USAGE');
  const [movementDirection, setMovementDirection] = useState<'add' | 'sub'>('add');
  const [movementQty, setMovementQty] = useState('');
  const [movementRemarks, setMovementRemarks] = useState('');
  const [savingMovement, setSavingMovement] = useState(false);
  const savingMovementRef = useRef(false);

  const openMovementModal = useCallback((item: MaterialStockSummary) => {
    if (savingMovementRef.current) return;
    setMovementModalKey((k) => k + 1);
    setMovementTarget(item);
    setMovementType('USAGE');
    setMovementDirection('add');
    setMovementQty('');
    setMovementRemarks('');
  }, []);

  const closeMovementModal = useCallback(() => {
    if (savingMovementRef.current) return;
    setMovementTarget(null);
    setMovementType('USAGE');
    setMovementDirection('add');
    setMovementQty('');
    setMovementRemarks('');
  }, []);

  const handleSaveMovement = async () => {
    if (!movementTarget || savingMovementRef.current || savingMovement) return;
    const trimmedQty = movementQty.trim();
    const isSignedPattern = movementType === 'ADJUSTMENT' ? /^[+-]?\d+(\.\d+)?$/ : /^\d+(\.\d+)?$/;
    const rawNum = Number(trimmedQty);
    if (!trimmedQty || !isSignedPattern.test(trimmedQty) || !Number.isFinite(rawNum)) {
      toast.error('Invalid Quantity', 'Enter a valid quantity.');
      return;
    }

    const hasExplicitSign = trimmedQty.startsWith('-') || trimmedQty.startsWith('+');
    const qty =
      movementType === 'ADJUSTMENT' && !hasExplicitSign && movementDirection === 'sub'
        ? -rawNum
        : rawNum;

    if (movementType === 'ADJUSTMENT' && qty === 0) {
      toast.error('Invalid Quantity', 'Adjustment quantity cannot be zero.');
      return;
    }
    if (movementType !== 'ADJUSTMENT' && qty <= 0) {
      toast.error('Invalid Quantity', 'Enter a positive quantity.');
      return;
    }
    if (movementType === 'USAGE' && qty > movementTarget.availableQuantity) {
      toast.error('Insufficient Stock', `Only ${movementTarget.availableQuantity} ${movementTarget.unit} available.`);
      return;
    }
    if (movementType === 'ADJUSTMENT' && qty < 0 && movementTarget.availableQuantity + qty < 0) {
      toast.error('Insufficient Stock', `Only ${movementTarget.availableQuantity} ${movementTarget.unit} available.`);
      return;
    }

    const targetSnapshot = movementTarget;
    savingMovementRef.current = true;
    setSavingMovement(true);
    try {
      await recordMaterialMovement({
        site_id: targetSnapshot.siteId,
        material_name: targetSnapshot.name,
        unit: targetSnapshot.unit,
        movement_type: movementType,
        quantity: qty,
        remarks: movementRemarks,
      });
      savingMovementRef.current = false;
      setSavingMovement(false);
      setMovementTarget(null);
      setMovementType('USAGE');
      setMovementDirection('add');
      setMovementQty('');
      setMovementRemarks('');
      toast.success('Stock Updated', `${movementType}: ${qty} ${targetSnapshot.unit} of ${targetSnapshot.name}`);
      await loadMovements();
    } catch (err) {
      savingMovementRef.current = false;
      setSavingMovement(false);
      toast.error('Update Failed', parseAppError(err, 'Could not record stock movement.').message);
    }
  };

  // Delete Purchase State
  const [materialToDelete, setMaterialToDelete] = useState<MaterialItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteSuccess, setShowDeleteSuccess] = useState(false);
  const [deletedMaterialName, setDeletedMaterialName] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleConfirmDelete = async () => {
    if (!materialToDelete) return;
    setIsDeleting(true);
    const name = materialToDelete.name;
    try {
      await softDeleteMaterial(materialToDelete.id);
      setIsDeleting(false);
      setMaterialToDelete(null);
      setDeletedMaterialName(name);
      setShowDeleteSuccess(true);
    } catch (err) {
      setIsDeleting(false);
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete material.');
    }
  };

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Materials"
        subtitle="Stock & Purchase History"
        showMenu={!params.siteId}
        showBack={Boolean(params.siteId)}
        showSearch
      />

      <View style={styles.topControls}>
        <SiteSelectorBar
          sites={sites}
          selectedSiteId={selectedSiteId}
          onSelectSite={setUserSiteId}
        />

        {/* Stock | Purchase History Tabs */}
        <View style={styles.tabRow}>
          <Pressable
            onPress={() => setActiveTab('stock')}
            style={[styles.tabBtn, activeTab === 'stock' && styles.tabBtnActive]}
          >
            <Boxes size={15} color={activeTab === 'stock' ? Colors.light.onPrimary : Colors.light.textSecondary} />
            <Text style={[styles.tabText, activeTab === 'stock' && styles.tabTextActive]}>
              Stock ({stockList.length})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setActiveTab('history')}
            style={[styles.tabBtn, activeTab === 'history' && styles.tabBtnActive]}
          >
            <ShoppingCart size={15} color={activeTab === 'history' ? Colors.light.onPrimary : Colors.light.textSecondary} />
            <Text style={[styles.tabText, activeTab === 'history' && styles.tabTextActive]}>
              Purchase History ({filteredPurchases.length})
            </Text>
          </Pressable>
        </View>

        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search material or supplier..."
        />

        <FlatList
          horizontal
          data={allCategories}
          keyExtractor={(item) => item}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.catList}
          renderItem={({ item }) => {
            const active = item === activeCategory;
            return (
              <Pressable
                onPress={() => setActiveCategory(item)}
                style={[styles.catChip, active && styles.catChipActive]}
              >
                <Text style={[styles.catChipText, active && styles.catChipTextActive]}>{item}</Text>
              </Pressable>
            );
          }}
        />
      </View>

      {isCached && (
        <OfflineIndicator
          lastUpdated={lastUpdated}
          onRetry={handleRefreshAll}
          style={{ marginHorizontal: Spacing.md, marginTop: Spacing.sm }}
        />
      )}

      {loading && !refreshing && materials.length === 0 ? (
        <MaterialsListSkeleton tab={activeTab} count={4} />
      ) : error && materials.length === 0 ? (
        (() => {
          const parsed = parseAppError(error);
          if (parsed.isNetworkError || isOffline) {
            return <NoInternetScreen onRetry={handleRefreshAll} />;
          }
          return <ErrorState title={parsed.title} message={parsed.message} onRetry={refetch} />;
        })()
      ) : activeTab === 'stock' ? (
        <FlatList
          data={stockList}
          keyExtractor={(item) => item.key}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={7}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefreshAll} />}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={styles.cardRow}>
                <View style={styles.cardInfo}>
                  <Text style={styles.cardTitle}>{item.name}</Text>
                  <Text style={styles.cardSub}>{item.category}</Text>
                </View>
                <View style={styles.stockBadge}>
                  <Text style={styles.stockQty}>
                    {item.availableQuantity} {item.unit}
                  </Text>
                  <Text style={styles.stockLabel}>Available</Text>
                </View>
              </View>
              <View style={styles.stockMetaRow}>
                <Text style={styles.metaText}>Purchased: {item.totalPurchased} {item.unit}</Text>
                <Text style={styles.metaText}>Used: {item.totalUsed} {item.unit}</Text>
                <Pressable
                  testID={`log-usage-btn-${item.name}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Log Usage for ${item.name}`}
                  onPress={() => openMovementModal(item)}
                  style={styles.adjustBtn}
                >
                  <ArrowDownUp size={13} color={Colors.light.brand} />
                  <Text style={styles.adjustBtnText}>Log Usage</Text>
                </Pressable>
              </View>
            </View>
          )}
          ListEmptyComponent={
            <EmptyState
              title="No stock items"
              description="Add a material purchase to start tracking site stock."
              actionLabel="Add Purchase"
              onAction={() =>
                router.push({ pathname: '/(app)/materials/add', params: { siteId: selectedSiteId } } as never)
              }
            />
          }
        />
      ) : (
        <FlatList
          data={filteredPurchases}
          keyExtractor={(item) => item.id}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={7}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefreshAll} />}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={styles.cardRow}>
                <View style={styles.cardInfo}>
                  <Text style={styles.cardTitle}>{item.name}</Text>
                  <Text style={styles.cardSub}>
                    {item.purchaseDate || item.lastUpdated} • {item.quantity} {item.unit} @ ₹{item.unitPrice}
                  </Text>
                  {item.supplier ? (
                    <Text style={styles.supplierText}>Supplier: {item.supplier}</Text>
                  ) : null}
                </View>
                <View style={styles.rightCol}>
                  <Money amount={item.totalCost} style={styles.totalCost} />
                  <EntityActionMenu
                    title={item.name}
                    subtitle={`${item.quantity} ${item.unit}`}
                    editLabel="Edit Purchase"
                    deleteLabel="Delete Purchase"
                    onEdit={() =>
                      router.push({ pathname: '/(app)/materials/edit', params: { id: item.id } } as never)
                    }
                    onDelete={() => setMaterialToDelete(item)}
                  />
                </View>
              </View>
            </View>
          )}
          onEndReached={() => {
            if (hasMore && !loadingMore && !loadMoreError) {
              void loadMore();
            }
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            loadingMore ? (
              <View style={{ paddingVertical: Spacing.md, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={Colors.light.brand} />
              </View>
            ) : loadMoreError ? (
              <View style={{ paddingVertical: Spacing.md, alignItems: 'center', gap: 6 }}>
                <Text style={{ color: Colors.light.error, fontSize: 13 }}>{loadMoreError}</Text>
                <Pressable
                  onPress={() => void loadMore()}
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading more purchases"
                  style={{
                    paddingHorizontal: Spacing.md,
                    paddingVertical: 8,
                    borderRadius: Radius.md,
                    backgroundColor: Colors.light.surfaceMuted,
                    borderWidth: 1,
                    borderColor: Colors.light.border,
                  }}
                >
                  <Text style={{ color: Colors.light.brand, fontWeight: '600', fontSize: 13 }}>Retry</Text>
                </Pressable>
              </View>
            ) : null
          }
          ListEmptyComponent={
            <EmptyState
              title="No purchases found"
              description="Record a material purchase for this site."
              actionLabel="Add Purchase"
              onAction={() =>
                router.push({ pathname: '/(app)/materials/add', params: { siteId: selectedSiteId } } as never)
              }
            />
          }
        />
      )}

      {/* Floating + Add Purchase Button */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add Purchase"
        onPress={() =>
          router.push({
            pathname: '/(app)/materials/add',
            params: { siteId: selectedSiteId },
          } as never)
        }
        style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
      >
        <Plus size={26} color={Colors.light.onPrimary} strokeWidth={2.5} />
      </Pressable>

      {/* Stock Movement Modal */}
      {movementTarget ? (
        <Modal
          key={`stock-movement-modal-${movementModalKey}`}
          visible
          transparent
          animationType="fade"
          onRequestClose={closeMovementModal}
        >
          <View style={styles.modalBackdrop} testID="stock-movement-modal">
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Update Stock — {movementTarget.name}</Text>
                <Pressable
                  testID="movement-modal-close"
                  accessibilityRole="button"
                  accessibilityLabel="Close stock movement modal"
                  onPress={closeMovementModal}
                  disabled={savingMovement}
                >
                  <X size={20} color={Colors.light.textSecondary} />
                </Pressable>
              </View>
              <Text style={styles.modalSub}>
                Available: {movementTarget.availableQuantity} {movementTarget.unit}
              </Text>

              <View style={styles.typeRow}>
                {(['USAGE', 'RETURN', 'ADJUSTMENT'] as const).map((t) => (
                  <Pressable
                    key={t}
                    testID={`movement-type-${t}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: movementType === t }}
                    onPress={() => {
                      setMovementType(t);
                      if (t !== 'ADJUSTMENT' && movementQty.trim().startsWith('-')) {
                        setMovementQty(movementQty.trim().slice(1));
                      }
                    }}
                    style={[styles.typeChip, movementType === t && styles.typeChipActive]}
                  >
                    <Text style={[styles.typeChipText, movementType === t && styles.typeChipTextActive]}>
                      {t}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {movementType === 'ADJUSTMENT' && (
                <View style={styles.typeRow}>
                  <Pressable
                    testID="adjustment-dir-add"
                    accessibilityRole="button"
                    accessibilityState={{ selected: movementDirection === 'add' }}
                    onPress={() => setMovementDirection('add')}
                    style={[styles.typeChip, movementDirection === 'add' && styles.typeChipActive]}
                  >
                    <Text style={[styles.typeChipText, movementDirection === 'add' && styles.typeChipTextActive]}>
                      + Increase
                    </Text>
                  </Pressable>
                  <Pressable
                    testID="adjustment-dir-sub"
                    accessibilityRole="button"
                    accessibilityState={{ selected: movementDirection === 'sub' }}
                    onPress={() => setMovementDirection('sub')}
                    style={[styles.typeChip, movementDirection === 'sub' && styles.typeChipActive]}
                  >
                    <Text style={[styles.typeChipText, movementDirection === 'sub' && styles.typeChipTextActive]}>
                      - Decrease
                    </Text>
                  </Pressable>
                </View>
              )}

              <TextInput
                testID="movement-qty-input"
                accessibilityLabel="Stock movement quantity"
                style={styles.modalInput}
                keyboardType="decimal-pad"
                placeholder={
                  movementType === 'ADJUSTMENT'
                    ? `${movementDirection === 'sub' ? 'Decrease' : 'Increase'} quantity (${movementTarget.unit})`
                    : `Quantity (${movementTarget.unit})`
                }
                value={movementQty}
                onChangeText={setMovementQty}
              />
              <TextInput
                testID="movement-remarks-input"
                accessibilityLabel="Stock movement remarks"
                style={styles.modalInput}
                placeholder="Remarks (optional)"
                value={movementRemarks}
                onChangeText={setMovementRemarks}
              />

              <Button
                title={savingMovement ? 'Saving...' : 'Save Stock Movement'}
                accessibilityLabel="Save Stock Movement"
                onPress={handleSaveMovement}
                loading={savingMovement}
                disabled={savingMovement}
              />
            </View>
          </View>
        </Modal>
      ) : null}

      <ConfirmDeleteDialog
        visible={Boolean(materialToDelete)}
        title="Delete Purchase"
        message={`Are you sure you want to delete "${materialToDelete?.name || ''}"?`}
        loading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setMaterialToDelete(null)}
      />
      <SuccessDialog
        visible={showDeleteSuccess}
        title="Deleted"
        message={`${deletedMaterialName} removed.`}
        onClose={() => setShowDeleteSuccess(false)}
      />
      <ErrorDialog
        visible={Boolean(deleteError)}
        title="Delete Failed"
        message={deleteError || ''}
        onClose={() => setDeleteError(null)}
      />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  topControls: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    gap: 8,
    backgroundColor: Colors.light.background,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    paddingBottom: 8,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  tabBtnActive: {
    backgroundColor: Colors.light.brand,
    borderColor: Colors.light.brand,
  },
  tabText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  tabTextActive: {
    color: Colors.light.onPrimary,
  },
  catList: {
    gap: 6,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  catChipActive: {
    backgroundColor: Colors.light.brandBg,
    borderColor: Colors.light.brand,
  },
  catChipText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  catChipTextActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  loadingWrap: {
    padding: Spacing.md,
    gap: Spacing.md,
  },
  listContent: {
    padding: Spacing.md,
    gap: 10,
    paddingBottom: 96,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    gap: 8,
    ...Shadows.sm,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardInfo: {
    flex: 1,
    gap: 2,
  },
  cardTitle: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  cardSub: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  supplierText: {
    ...Typography.caption,
    color: Colors.light.brand,
    fontWeight: '500',
  },
  stockBadge: {
    alignItems: 'flex-end',
    backgroundColor: Colors.light.brandBg,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
  },
  stockQty: {
    ...Typography.cardTitle,
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  stockLabel: {
    fontSize: 10,
    color: Colors.light.textSecondary,
  },
  stockMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  metaText: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  adjustBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.brandBg,
  },
  adjustBtnText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  rightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  totalCost: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  modalSub: {
    ...Typography.secondary,
    color: Colors.light.brand,
    fontWeight: '600',
  },
  typeRow: {
    flexDirection: 'row',
    gap: 6,
  },
  typeChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surfaceMuted,
    alignItems: 'center',
  },
  typeChipActive: {
    backgroundColor: Colors.light.brand,
  },
  typeChipText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  typeChipTextActive: {
    color: Colors.light.onPrimary,
  },
  modalInput: {
    height: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceMuted,
    paddingHorizontal: 12,
    fontSize: 15,
    color: Colors.light.text,
  },
  fab: {
    position: 'absolute',
    right: Spacing.lg,
    bottom: Spacing.lg,
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.brand,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.lg,
  },
  fabPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
});
