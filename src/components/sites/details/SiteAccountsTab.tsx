import React, { useMemo, useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  Pressable,
  Keyboard,
} from 'react-native';
import { BookOpen, RotateCcw, SearchX, SlidersHorizontal } from 'lucide-react-native';
import {
  Colors,
  InputTokens,
  LayoutTokens,
  Radius,
  Spacing,
  Typography,
} from '@/constants/theme';
import type { SiteAccountSummary, UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  buildGroupedLedgerRows,
  countActiveSiteAccountFacetFilters,
  getLedgerDateRangeLabel,
  getLedgerTransactionTypeLabel,
  type FilteredLedgerSummary,
  type LedgerDateRangeFilter,
  type LedgerListRow,
  type LedgerTransactionTypeFilter,
  type SiteAccountLedgerFilters,
} from '@/lib/siteAccountsLedger';
import { Money } from '@/components/ui/Money';
import { SearchBar } from '@/components/ui/SearchBar';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { SiteCostCashTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { SiteAccountLedgerRow } from './SiteAccountLedgerRow';
import { SiteAccountsFilterSheet } from './SiteAccountsFilterSheet';

interface SiteAccountsTabProps {
  siteName: string;
  isSiteReadOnly?: boolean;
  summary: SiteAccountSummary | null;
  filteredSummary: FilteredLedgerSummary | null;
  hasActiveFilters: boolean;
  searchQuery: string;
  filters: SiteAccountLedgerFilters;
  entries: UnifiedLedgerItem[];
  totalEntriesCount: number;
  hasMore: boolean;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  isCached: boolean;
  cachedAt: string | null;
  onSearchQueryChange: (query: string) => void;
  onApplyFilters: (next: {
    transactionType: LedgerTransactionTypeFilter;
    dateRange: LedgerDateRangeFilter;
    customStartDate: string | null;
    customEndDate: string | null;
  }) => void;
  onResetFilters: () => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  onRetry: () => void;
  onAddExpense: () => void;
  onEditEntry: (item: UnifiedLedgerItem) => void;
  onRequestDeleteEntry: (item: UnifiedLedgerItem) => void;
}

export function SiteAccountsTab({
  siteName,
  isSiteReadOnly = false,
  summary,
  filteredSummary,
  hasActiveFilters,
  searchQuery,
  filters,
  entries,
  totalEntriesCount,
  hasMore,
  loading,
  refreshing,
  error,
  isCached,
  cachedAt,
  onSearchQueryChange,
  onApplyFilters,
  onResetFilters,
  onRefresh,
  onLoadMore,
  onRetry,
  onAddExpense,
  onEditEntry,
  onRequestDeleteEntry,
}: SiteAccountsTabProps) {
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const rows = useMemo(() => buildGroupedLedgerRows(entries), [entries]);
  const activeFacetCount = useMemo(
    () => countActiveSiteAccountFacetFilters(filters),
    [filters],
  );

  const activeFilterChips = useMemo(() => {
    const chips: string[] = [];
    if (filters.transactionType !== 'all') {
      chips.push(getLedgerTransactionTypeLabel(filters.transactionType));
    }
    if (filters.dateRange !== 'all') {
      chips.push(
        getLedgerDateRangeLabel(
          filters.dateRange,
          filters.customStartDate,
          filters.customEndDate,
        ),
      );
    }
    return chips;
  }, [filters]);

  const handleOpenFilters = useCallback(() => {
    Keyboard.dismiss();
    setFilterSheetVisible(true);
  }, []);

  const renderHeader = useCallback(() => {
    if (!summary) return null;

    const balanceColor =
      summary.balance >= 0 ? Colors.light.success : Colors.light.error;

    return (
      <View style={styles.headerWrap}>
        {isCached && cachedAt ? (
          <OfflineIndicator
            lastUpdated={cachedAt}
            onRetry={onRetry}
            style={styles.offlineBanner}
          />
        ) : null}

        <View style={styles.summaryCard}>
          {filteredSummary ? (
            <View style={styles.summaryScopeHeader}>
              <Text style={styles.summaryScopeTitle}>Overall Site Summary</Text>
              <Text style={styles.summaryScopeHint}>All site records</Text>
            </View>
          ) : null}
          <View style={styles.summaryGrid}>
            <View style={[styles.summaryCell, styles.summaryCellTopLeft]}>
              <Text style={styles.summaryLabel}>Balance</Text>
              <Money
                amount={summary.balance}
                style={[styles.summaryValue, { color: balanceColor }]}
              />
            </View>
            <View style={[styles.summaryCell, styles.summaryCellTopRight]}>
              <Text style={styles.summaryLabel}>Total Expense</Text>
              <Money
                amount={summary.projectCost.total}
                style={[styles.summaryValue, { color: Colors.light.text }]}
              />
            </View>
            <View style={[styles.summaryCell, styles.summaryCellBottomLeft]}>
              <Text style={styles.summaryLabel}>Total In</Text>
              <Money
                amount={summary.paymentIn}
                style={[styles.summaryValueCompact, { color: Colors.light.success }]}
              />
            </View>
            <View style={[styles.summaryCell, styles.summaryCellBottomRight]}>
              <Text style={styles.summaryLabel}>Total Out</Text>
              <Money
                amount={summary.paymentOut}
                style={[styles.summaryValueCompact, { color: Colors.light.error }]}
              />
            </View>
          </View>
        </View>

        {filteredSummary ? (
          <View style={styles.filteredCard}>
            <View style={styles.filteredHeader}>
              <View style={styles.filteredTitleWrap}>
                <Text style={styles.filteredTitle}>Filtered Results</Text>
                <View style={styles.matchCountPill}>
                  <Text style={styles.matchCountText}>
                    {filteredSummary.matchingCount}{' '}
                    {filteredSummary.matchingCount === 1 ? 'match' : 'matches'}
                  </Text>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reset Filters"
                onPress={onResetFilters}
                style={({ pressed }) => [styles.resetBtn, pressed && styles.pressed]}
              >
                <RotateCcw size={12} color={Colors.light.brand} strokeWidth={2.2} />
                <Text style={styles.resetBtnText}>Reset Filters</Text>
              </Pressable>
            </View>

            {activeFilterChips.length > 0 ? (
              <Text style={styles.activeFilterSummary} numberOfLines={1}>
                {activeFilterChips.join(' · ')}
              </Text>
            ) : null}

            <View style={styles.filteredTotalsRow}>
              <View style={styles.filteredStat}>
                <Text style={styles.filteredStatLabel}>Filtered Expense</Text>
                <Money
                  amount={filteredSummary.expensesTotal}
                  style={[styles.filteredStatValue, { color: Colors.light.text }]}
                />
              </View>
              <View style={styles.filteredStatDivider} />
              <View style={styles.filteredStat}>
                <Text style={styles.filteredStatLabel}>Filtered In</Text>
                <Money
                  amount={filteredSummary.paymentIn}
                  style={[styles.filteredStatValue, { color: Colors.light.success }]}
                />
              </View>
              <View style={styles.filteredStatDivider} />
              <View style={styles.filteredStat}>
                <Text style={styles.filteredStatLabel}>Filtered Out</Text>
                <Money
                  amount={filteredSummary.paymentOut}
                  style={[styles.filteredStatValue, { color: Colors.light.error }]}
                />
              </View>
            </View>

            {filteredSummary.quantityTotalsByUnit.length > 0 ? (
              <View style={styles.quantityTotalsWrap}>
                <Text style={styles.quantityTotalsLabel}>Quantities:</Text>
                <View style={styles.quantityPillsWrap}>
                  {filteredSummary.quantityTotalsByUnit.map((q) => (
                    <View key={q.unit.toLowerCase()} style={styles.quantityPill}>
                      <Text style={styles.quantityPillText}>
                        {q.totalQuantity} {q.unit}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        {rows.length > 0 ? (
          <View style={styles.ledgerHeadingRow}>
            <Text style={styles.ledgerHeading}>
              {filteredSummary ? 'Matching Entries' : 'Accounts Ledger'}
            </Text>
            <Text style={styles.ledgerCount}>
              {totalEntriesCount} {totalEntriesCount === 1 ? 'entry' : 'entries'}
            </Text>
          </View>
        ) : null}
      </View>
    );
  }, [
    summary,
    isCached,
    cachedAt,
    onRetry,
    filteredSummary,
    onResetFilters,
    activeFilterChips,
    rows.length,
    totalEntriesCount,
  ]);

  const renderItem = useCallback(
    ({ item, index }: { item: LedgerListRow; index: number }) => {
      if (item.type === 'header') {
        return (
          <View style={styles.dateHeader}>
            <Text style={styles.dateHeaderText}>{item.label}</Text>
            <Text style={styles.dateHeaderCount}>
              {item.count} {item.count === 1 ? 'item' : 'items'}
            </Text>
          </View>
        );
      }

      const nextRow = rows[index + 1];
      const isLastInGroup = !nextRow || nextRow.type === 'header';

      return (
        <View style={[styles.rowOuter, isLastInGroup && styles.rowOuterLast]}>
          <SiteAccountLedgerRow
            item={item.item}
            isSiteReadOnly={isSiteReadOnly}
            isLastInGroup={isLastInGroup}
            onEdit={onEditEntry}
            onDelete={onRequestDeleteEntry}
          />
        </View>
      );
    },
    [rows, isSiteReadOnly, onEditEntry, onRequestDeleteEntry],
  );

  const renderEmpty = useCallback(() => {
    if (error) {
      return (
        <View style={styles.stateWrap}>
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
        <View style={styles.stateWrap}>
          <EmptyState
            icon={<SearchX size={34} color={Colors.light.textMuted} strokeWidth={1.8} />}
            title="No matching transactions"
            description="No entries match your search or selected filters. Try adjusting or resetting filters."
            actionLabel="Reset Filters"
            onAction={onResetFilters}
          />
        </View>
      );
    }

    return (
      <View style={styles.stateWrap}>
        <EmptyState
          icon={<BookOpen size={34} color={Colors.light.textMuted} strokeWidth={1.8} />}
          title="No account entries yet"
          description={`Expenses, material purchases, labour payments, and cash entries for ${siteName} will appear here in chronological order.`}
          actionLabel={!isSiteReadOnly ? 'Add Expense' : undefined}
          onAction={!isSiteReadOnly ? onAddExpense : undefined}
        />
      </View>
    );
  }, [error, onRetry, hasActiveFilters, onResetFilters, siteName, isSiteReadOnly, onAddExpense]);

  const renderFooter = useCallback(() => {
    if (!hasMore) {
      return <View style={styles.footerSpacer} />;
    }

    return (
      <View style={styles.loadMoreWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Load more account entries"
          onPress={onLoadMore}
          style={({ pressed }) => [styles.loadMoreBtn, pressed && styles.pressed]}
        >
          <Text style={styles.loadMoreText}>
            Showing {entries.length} of {totalEntriesCount} · Load more
          </Text>
        </Pressable>
      </View>
    );
  }, [hasMore, onLoadMore, entries.length, totalEntriesCount]);

  if (loading && !summary && entries.length === 0) {
    return (
      <View style={styles.loadingWrap}>
        <SiteCostCashTabSkeleton />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.toolbarWrap}>
        <SearchBar
          value={searchQuery}
          onChangeText={onSearchQueryChange}
          placeholder="Search Cement, JCB, supplier..."
          style={styles.searchBar}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            activeFacetCount > 0
              ? `Filter accounts, ${activeFacetCount} active`
              : 'Filter accounts'
          }
          onPress={handleOpenFilters}
          style={({ pressed }) => [
            styles.filterBtn,
            activeFacetCount > 0 && styles.filterBtnActive,
            pressed && styles.pressed,
          ]}
        >
          <SlidersHorizontal
            size={18}
            color={activeFacetCount > 0 ? Colors.light.brand : Colors.light.textSecondary}
            strokeWidth={2}
          />
          {activeFacetCount > 0 ? (
            <View style={styles.filterBadge}>
              <Text style={styles.filterBadgeText}>{activeFacetCount}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(row) => row.id}
        renderItem={renderItem}
        ListHeaderComponent={renderHeader}
        ListEmptyComponent={renderEmpty}
        ListFooterComponent={renderFooter}
        onEndReached={hasMore ? onLoadMore : undefined}
        onEndReachedThreshold={0.35}
        initialNumToRender={15}
        maxToRenderPerBatch={15}
        windowSize={7}
        removeClippedSubviews
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.light.brand}
            colors={[Colors.light.brand]}
          />
        }
      />

      <SiteAccountsFilterSheet
        visible={filterSheetVisible}
        filters={filters}
        onClose={() => setFilterSheetVisible(false)}
        onApply={onApplyFilters}
        onResetAll={onResetFilters}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  toolbarWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.smd,
    paddingBottom: Spacing.xs,
  },
  searchBar: {
    flex: 1,
    minHeight: 42,
    backgroundColor: Colors.light.surface,
  },
  filterBtn: {
    width: 42,
    height: InputTokens.minHeight - 2,
    borderRadius: InputTokens.borderRadius,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBtnActive: {
    borderColor: Colors.light.brand,
    backgroundColor: Colors.light.brandBg,
  },
  filterBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 17,
    height: 17,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.brand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  filterBadgeText: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '700',
    color: Colors.light.onPrimary,
  },
  loadingWrap: {
    flex: 1,
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.md,
  },
  listContent: {
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing['2xl'],
  },
  headerWrap: {
    gap: Spacing.smd,
    marginBottom: Spacing.xs,
  },
  offlineBanner: {
    marginBottom: 0,
  },
  summaryCard: {
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  summaryScopeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    backgroundColor: Colors.light.surfaceMuted,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  summaryScopeTitle: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    color: Colors.light.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  summaryScopeHint: {
    fontSize: 11,
    lineHeight: 15,
    color: Colors.light.textMuted,
  },
  filteredCard: {
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.smd,
    gap: Spacing.xs,
  },
  filteredHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  filteredTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flex: 1,
  },
  filteredTitle: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  matchCountPill: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  matchCountText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    color: Colors.light.text,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  resetBtnText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  activeFilterSummary: {
    fontSize: 11,
    lineHeight: 15,
    color: Colors.light.textSecondary,
    fontWeight: '500',
  },
  filteredTotalsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    marginTop: 2,
  },
  filteredStat: {
    flex: 1,
    gap: 1,
    paddingHorizontal: 4,
  },
  filteredStatDivider: {
    width: 1,
    height: 24,
    backgroundColor: Colors.light.borderSubtle,
  },
  filteredStatLabel: {
    fontSize: 10,
    lineHeight: 13,
    color: Colors.light.textSecondary,
  },
  filteredStatValue: {
    ...Typography.caption,
    fontWeight: '700',
  },
  quantityTotalsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  quantityTotalsLabel: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  quantityPillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  quantityPill: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  quantityPillText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    color: Colors.light.text,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  summaryCell: {
    width: '50%',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.smd,
    gap: 2,
  },
  summaryCellTopLeft: {
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: Colors.light.borderSubtle,
  },
  summaryCellTopRight: {
    borderBottomWidth: 1,
    borderColor: Colors.light.borderSubtle,
  },
  summaryCellBottomLeft: {
    borderRightWidth: 1,
    borderColor: Colors.light.borderSubtle,
  },
  summaryCellBottomRight: {},
  summaryLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  summaryValue: {
    ...Typography.financialLarge,
    fontSize: 18,
    lineHeight: 24,
  },
  summaryValueCompact: {
    ...Typography.financialMedium,
    fontSize: 15,
    lineHeight: 21,
  },
  ledgerHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.xs,
    paddingHorizontal: 2,
  },
  ledgerHeading: {
    ...Typography.formLabel,
    color: Colors.light.text,
  },
  ledgerCount: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  dateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.smd,
    paddingVertical: 7,
    marginTop: Spacing.smd,
    backgroundColor: Colors.light.surfaceMuted,
    borderTopLeftRadius: Radius.md,
    borderTopRightRadius: Radius.md,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Colors.light.border,
  },
  dateHeaderText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  dateHeaderCount: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  rowOuter: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  rowOuterLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: Radius.md,
    borderBottomRightRadius: Radius.md,
  },
  stateWrap: {
    marginTop: Spacing.md,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.md,
  },
  loadMoreWrap: {
    alignItems: 'center',
    paddingVertical: Spacing.md,
  },
  loadMoreBtn: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
  },
  loadMoreText: {
    ...Typography.caption,
    color: Colors.light.brand,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.75,
  },
  footerSpacer: {
    height: Spacing.md,
  },
});
