import React from 'react';
import { View, Text, StyleSheet, Pressable, TextInput } from 'react-native';
import { router } from 'expo-router';
import { Package, ShoppingCart, Boxes, Pencil, Trash2, X } from 'lucide-react-native';
import { MaterialItem } from '@/types/dashboard';
import { MaterialStockSummary } from '@/services/materials';
import { Money } from '@/components/ui/Money';
import { SiteMaterialsTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { Button } from '@/components/ui/Button';
import { UiStyles } from '@/constants/uiStyles';
import { Colors, Spacing, Typography, Radius, Shadows } from '@/constants/theme';

interface SiteMaterialsTabProps {
  siteId: string;
  siteName: string;
  materialsLoading: boolean;
  materialSubTab: 'stock' | 'history';
  onChangeSubTab: (tab: 'stock' | 'history') => void;
  siteStockList: MaterialStockSummary[];
  filteredMaterials: MaterialItem[];
  materialSearchQuery: string;
  onChangeSearchQuery: (query: string) => void;
  onOpenAddMaterial: () => void;
  onOpenEditMaterial: (mat: MaterialItem) => void;
  onRequestDeleteMaterial: (mat: MaterialItem) => void;
  hasMoreMaterials?: boolean;
  loadingMoreMaterials?: boolean;
  loadMoreMaterialsError?: string | null;
  onLoadMoreMaterials?: () => void;
}

export function SiteMaterialsTab({
  siteId,
  siteName,
  materialsLoading,
  materialSubTab,
  onChangeSubTab,
  siteStockList,
  filteredMaterials,
  materialSearchQuery,
  onChangeSearchQuery,
  onOpenAddMaterial,
  onOpenEditMaterial,
  onRequestDeleteMaterial,
  hasMoreMaterials,
  loadingMoreMaterials,
  loadMoreMaterialsError,
  onLoadMoreMaterials,
}: SiteMaterialsTabProps) {
  return (
    <View style={styles.tabContent}>
      <View style={styles.matSubTabBar}>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: materialSubTab === 'stock' }}
          onPress={() => onChangeSubTab('stock')}
          style={[styles.matSubTabItem, materialSubTab === 'stock' && styles.matSubTabItemActive]}
        >
          <Text
            style={[styles.matSubTabText, materialSubTab === 'stock' && styles.matSubTabTextActive]}
          >
            Stock
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: materialSubTab === 'history' }}
          onPress={() => onChangeSubTab('history')}
          style={[
            styles.matSubTabItem,
            materialSubTab === 'history' && styles.matSubTabItemActive,
          ]}
        >
          <Text
            style={[
              styles.matSubTabText,
              materialSubTab === 'history' && styles.matSubTabTextActive,
            ]}
          >
            Purchase History
          </Text>
        </Pressable>
      </View>

      {materialsLoading && siteStockList.length === 0 && filteredMaterials.length === 0 ? (
        <SiteMaterialsTabSkeleton subTab={materialSubTab} />
      ) : materialSubTab === 'stock' ? (
        siteStockList.length === 0 ? (
          <View style={styles.emptyCard}>
            <Boxes size={40} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>No material stock yet</Text>
            <Text style={styles.emptySub}>
              Record your first material purchase for {siteName}.
            </Text>
          </View>
        ) : (
          <View style={styles.matStockList}>
            {siteStockList.map((item) => (
              <Pressable
                key={item.key}
                style={styles.matStockCard}
                onPress={() =>
                  router.push({ pathname: '/(app)/materials', params: { siteId } } as never)
                }
              >
                <View style={styles.matStockThumb}>
                  <Package size={24} color={Colors.light.brand} />
                </View>
                <View style={styles.matStockInfo}>
                  <Text style={styles.matStockName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <View style={styles.matStockPill}>
                    <Text style={styles.matStockPillText}>
                      Stock : {item.availableQuantity} {item.unit}
                    </Text>
                  </View>
                </View>
              </Pressable>
            ))}
          </View>
        )
      ) : (
        <>
          <View style={styles.searchRow}>
            <TextInput
              style={styles.searchInput}
              placeholder="Search purchases by name or category..."
              placeholderTextColor={Colors.light.textMuted}
              value={materialSearchQuery}
              onChangeText={onChangeSearchQuery}
            />
            {materialSearchQuery.length > 0 && (
              <Pressable onPress={() => onChangeSearchQuery('')} style={styles.clearSearchBtn}>
                <X size={16} color={Colors.light.textMuted} />
              </Pressable>
            )}
          </View>

          {filteredMaterials.length === 0 ? (
            <View style={styles.emptyCard}>
              <Boxes size={40} color={Colors.light.textMuted} />
              <Text style={styles.emptyTitle}>No matching purchases</Text>
              <Text style={styles.emptySub}>Add a purchase or adjust your search query.</Text>
            </View>
          ) : (
            filteredMaterials.map((mat) => (
              <Pressable
                key={mat.id}
                style={styles.itemCard}
                onPress={() => onOpenEditMaterial(mat)}
              >
                <View style={styles.itemCardHeader}>
                  <View style={styles.itemCardTitleWrap}>
                    <Text style={styles.itemTitle}>{mat.name}</Text>
                    <Text style={styles.itemCategory}>
                      {mat.category} • {mat.purchaseDate || mat.lastUpdated}
                    </Text>
                  </View>
                  <Money amount={mat.totalCost} style={styles.itemMetricValueHighlight} />
                </View>

                <View style={styles.itemMetricsRow}>
                  <View style={styles.itemMetricCol}>
                    <Text style={styles.itemMetricLabel}>Quantity</Text>
                    <Text style={styles.itemMetricValue}>
                      {mat.quantity} {mat.unit}
                    </Text>
                  </View>
                  <View style={styles.itemMetricCol}>
                    <Text style={styles.itemMetricLabel}>Unit Rate</Text>
                    <Text style={styles.itemMetricValue}>
                      ₹{mat.unitPrice} / {mat.unit}
                    </Text>
                  </View>
                </View>

                <View style={styles.itemCardActions}>
                  <Pressable
                    style={styles.itemActionBtn}
                    onPress={(e) => {
                      e.stopPropagation();
                      onOpenEditMaterial(mat);
                    }}
                  >
                    <Pencil size={14} color={Colors.light.primary} />
                    <Text style={styles.itemActionText}>Edit</Text>
                  </Pressable>
                  <Pressable
                    style={styles.itemActionBtn}
                    onPress={(e) => {
                      e.stopPropagation();
                      onRequestDeleteMaterial(mat);
                    }}
                  >
                    <Trash2 size={14} color={Colors.light.error} />
                    <Text style={[styles.itemActionText, { color: Colors.light.error }]}>
                      Delete
                    </Text>
                  </Pressable>
                </View>
              </Pressable>
            ))
          )}
          {(hasMoreMaterials || loadingMoreMaterials || loadMoreMaterialsError) && onLoadMoreMaterials && (
            <View style={{ alignItems: 'center', paddingVertical: Spacing.xs, gap: 6 }}>
              {loadMoreMaterialsError ? (
                <Text style={{ color: Colors.light.error, fontSize: 12 }}>{loadMoreMaterialsError}</Text>
              ) : null}
              <Button
                title={loadingMoreMaterials ? 'Loading...' : loadMoreMaterialsError ? 'Retry Load More' : 'Load More Purchases'}
                variant="outline"
                disabled={Boolean(loadingMoreMaterials)}
                onPress={onLoadMoreMaterials}
              />
            </View>
          )}
        </>
      )}

      <Button
        title="Add Purchase"
        onPress={onOpenAddMaterial}
        icon={<ShoppingCart size={16} color={Colors.light.onPrimary} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tabContent: {
    gap: Spacing.md,
  },
  matSubTabBar: {
    flexDirection: 'row',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  matSubTabItem: {
    flex: 1,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  matSubTabItemActive: {
    borderBottomColor: Colors.light.brand,
    backgroundColor: Colors.light.brandBg,
  },
  matSubTabText: {
    ...Typography.secondary,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  matSubTabTextActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  matStockList: {
    gap: 10,
  },
  matStockCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    ...Shadows.sm,
  },
  matStockThumb: {
    width: 56,
    height: 56,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  matStockInfo: {
    flex: 1,
    gap: 6,
    alignItems: 'flex-start',
  },
  matStockName: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  matStockPill: {
    backgroundColor: Colors.light.successBg,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  matStockPillText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.success,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.md,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: Colors.light.text,
  },
  clearSearchBtn: {
    padding: 4,
  },
  emptyCard: {
    ...UiStyles.card,
    padding: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    ...Typography.body,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: Spacing.sm,
  },
  emptySub: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 260,
  },
  itemCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  itemCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.sm,
  },
  itemCardTitleWrap: {
    flex: 1,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.text,
  },
  itemCategory: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  itemMetricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surfaceMuted,
    padding: 10,
    borderRadius: Radius.md,
    marginBottom: Spacing.sm,
  },
  itemMetricCol: {
    flex: 1,
  },
  itemMetricLabel: {
    fontSize: 10,
    color: Colors.light.textSecondary,
  },
  itemMetricValue: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 2,
  },
  itemMetricValueHighlight: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.brand,
    marginTop: 2,
  },
  itemCardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.md,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  itemActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  itemActionText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.primary,
  },
});
