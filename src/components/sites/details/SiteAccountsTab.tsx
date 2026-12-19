import React, { useMemo, useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  FlatList,
  RefreshControl,
  Pressable,
  Keyboard,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { Text } from '@/components/primitives/text';
import { useTheme } from '@/hooks/use-theme';
import type { SiteAccountSummary, UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  buildGroupedLedgerRows,
  countActiveSiteAccountFacetFilters,
  getLedgerDateRangeLabel,
  getLedgerEntryCapabilities,
  getLedgerTransactionTypeLabel,
  type FilteredLedgerSummary,
  type LedgerDateRangeFilter,
  type LedgerListRow,
  type LedgerTransactionTypeFilter,
  type SiteAccountLedgerFilters,
} from '@/lib/siteAccountsLedger';
import type { SiteLaborDailyRow, WeeklyLabourSettlementRow } from '@/types/database';
import { SiteAccountsSummaryCard } from './SiteAccountsSummaryCard';
import type { BudgetSummary } from '@/lib/finance';
import { SiteCostCashTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { SiteAccountLedgerRow } from './SiteAccountLedgerRow';
import { SiteAccountEntryDetailsSheet } from './SiteAccountEntryDetailsSheet';
import { SiteAccountsFilterSheet } from './SiteAccountsFilterSheet';
import { SiteAccountsExportSheet } from './SiteAccountsExportSheet';
import { SiteWeeklySalaryView } from './SiteWeeklySalaryView';
import {
  SiteAccountsStickyControls,
  type AccountsSubTab,
} from './SiteAccountsStickyControls';
import { SiteAccountsFilteredSummary } from './SiteAccountsFilteredSummary';
import { SiteAccountsEmptyState } from './SiteAccountsEmptyState';
import { router } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { createSiteAccountsReportSnapshot, type ReportFormat } from '@/lib/reportExport';
import { registerReportSnapshot } from '@/lib/reportPreviewStore';
import { type SiteAccountsExportScope } from '@/lib/siteAccountsReport';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

export type { AccountsSubTab };

type AccountsListRow =
  | { type: 'filtered-summary'; id: '__filtered_summary__' }
  | { type: 'ledger-heading'; id: '__ledger_heading__' }
  | { type: 'empty'; id: '__empty__' }
  | LedgerListRow;

interface SiteAccountsTabProps {
  siteId?: string;
  siteName: string;
  siteLocation?: string | null;
  isSiteReadOnly?: boolean;
  subTab?: AccountsSubTab;
  onSubTabChange?: (next: AccountsSubTab) => void;
  cachedLaborHistory?: SiteLaborDailyRow[];
  weeklyExportSheetVisible?: boolean;
  onCloseWeeklyExportSheet?: () => void;
  onWeeklyExportAvailabilityChange?: (canExport: boolean) => void;
  settlements?: readonly WeeklyLabourSettlementRow[];
  allocatedAdvanceIds?: ReadonlySet<string>;
  summary: SiteAccountSummary | null;
  budgetSummary?: BudgetSummary | null;
  filteredSummary: FilteredLedgerSummary | null;
  hasActiveFilters: boolean;
  searchQuery: string;
  filters: SiteAccountLedgerFilters;
  entries: UnifiedLedgerItem[];
  allEntries?: UnifiedLedgerItem[];
  filteredEntries?: UnifiedLedgerItem[];
  totalEntriesCount: number;
  allEntriesCount?: number;
  hasMore: boolean;
  onFetchExportEntries?: (scope: 'all' | 'filtered') => Promise<{ entries: UnifiedLedgerItem[] }>;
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
  onAddExpense?: () => void;
  onEditEntry: (item: UnifiedLedgerItem) => void;
  onRequestDeleteEntry: (item: UnifiedLedgerItem) => void;
  onReverseSettlement?: (settlement: WeeklyLabourSettlementRow) => void;
}

const NOOP = () => {};

export const SiteAccountsTab = React.memo(function SiteAccountsTab({
  siteId,
  siteName,
  siteLocation,
  isSiteReadOnly = false,
  subTab,
  onSubTabChange,
  cachedLaborHistory,
  weeklyExportSheetVisible = false,
  onCloseWeeklyExportSheet,
  onWeeklyExportAvailabilityChange,
  settlements,
  allocatedAdvanceIds,
  summary,
  budgetSummary,
  filteredSummary,
  hasActiveFilters,
  searchQuery,
  filters,
  entries,
  allEntries,
  filteredEntries,
  totalEntriesCount,
  allEntriesCount,
  hasMore,
  onFetchExportEntries,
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
  onEditEntry,
  onRequestDeleteEntry,
  onReverseSettlement,
}: SiteAccountsTabProps) {
  const theme = useTheme();
  const [internalSubTab, setInternalSubTab] = useState<AccountsSubTab>('all');
  const activeSubTab = subTab ?? internalSubTab;
  const [hasVisitedWeekly, setHasVisitedWeekly] = useState(activeSubTab === 'weekly');

  const summaryHeightSV = useSharedValue(0);
  const headerCollapseSV = useSharedValue(0);
  const scrollOffsetsRef = useRef<{ siteId: string | undefined; all: number; weekly: number }>({
    siteId,
    all: 0,
    weekly: 0,
  });

  const handleSummaryLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      if (nextHeight > 0 && Math.abs(nextHeight - summaryHeightSV.get()) > 0.5) {
        summaryHeightSV.set(nextHeight);
        if (headerCollapseSV.get() > nextHeight) {
          headerCollapseSV.set(nextHeight);
        }
      }
    },
    [summaryHeightSV, headerCollapseSV],
  );

  const handleSubTabScroll = useCallback(
    (tab: AccountsSubTab, rawY: number) => {
      const currentY = Math.max(0, rawY);
      const prevY = scrollOffsetsRef.current[tab];
      scrollOffsetsRef.current[tab] = currentY;
      const deltaY = currentY - prevY;
      const maxCollapse = summaryHeightSV.get();
      if (maxCollapse <= 0 || deltaY === 0) return;

      const currentCollapse = headerCollapseSV.get();
      if (deltaY > 0) {
        headerCollapseSV.set(Math.min(maxCollapse, currentCollapse + deltaY));
      } else if (currentY <= maxCollapse) {
        headerCollapseSV.set(Math.max(0, Math.min(currentCollapse, currentY)));
      }
    },
    [headerCollapseSV, summaryHeightSV],
  );

  useEffect(() => {
    if (scrollOffsetsRef.current.siteId !== siteId) {
      scrollOffsetsRef.current = { siteId, all: 0, weekly: 0 };
      headerCollapseSV.set(0);
      summaryHeightSV.set(0);
    }
  }, [siteId, headerCollapseSV, summaryHeightSV]);

  const handleAllEntriesScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      handleSubTabScroll('all', event.nativeEvent.contentOffset.y);
    },
    [handleSubTabScroll],
  );

  const handleWeeklyScroll = useCallback(
    (offsetY: number) => {
      handleSubTabScroll('weekly', offsetY);
    },
    [handleSubTabScroll],
  );

  const summaryClipStyle = useAnimatedStyle(() => {
    const h = summaryHeightSV.value;
    if (h <= 0) return {};
    return {
      height: Math.max(0, h - headerCollapseSV.value),
      overflow: 'hidden',
    };
  });

  const summaryTranslateStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -headerCollapseSV.value }],
  }));

  const memoizedSettlements = useMemo(
    () => (settlements ? [...settlements] : undefined),
    [settlements],
  );
  const handleSelectSubTab = useCallback(
    (next: AccountsSubTab) => {
      Keyboard.dismiss();
      if (next === 'weekly') {
        setHasVisitedWeekly(true);
      }
      if (onSubTabChange) {
        onSubTabChange(next);
      } else {
        setInternalSubTab(next);
      }
    },
    [onSubTabChange],
  );
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [exportSheetVisible, setExportSheetVisible] = useState(false);
  const [detailsEntry, setDetailsEntry] = useState<UnifiedLedgerItem | null>(null);
  const [exporting, setExporting] = useState(false);
  const exportingRef = React.useRef(false);
  const rows = useMemo(() => buildGroupedLedgerRows(entries), [entries]);
  const fullExportEntries = allEntries ?? entries;
  const filteredExportEntries = filteredEntries ?? entries;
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

  const handleOpenExport = useCallback(() => {
    Keyboard.dismiss();
    setExportSheetVisible(true);
  }, []);

  const handleCloseFilterSheet = useCallback(() => setFilterSheetVisible(false), []);
  const handleCloseExportSheetModal = useCallback(() => setExportSheetVisible(false), []);
  const handleCloseDetailsSheet = useCallback(() => setDetailsEntry(null), []);

  const handleExport = useCallback(
    async (scope: SiteAccountsExportScope, format: ReportFormat) => {
      if (exportingRef.current || exporting) return;
      exportingRef.current = true;
      setExporting(true);
      try {
        let sourceEntries =
          scope === 'filtered' ? filteredExportEntries : fullExportEntries;
        if (onFetchExportEntries) {
          const fetched = await onFetchExportEntries(scope === 'filtered' ? 'filtered' : 'all');
          sourceEntries = fetched.entries;
        }
        const snapshot = createSiteAccountsReportSnapshot({
          siteId,
          siteName,
          scope,
          filters,
          entries: sourceEntries,
          totalBudget:
            scope === 'full'
              ? (budgetSummary?.totalBudget ?? summary?.budget.projectBudget ?? null)
              : null,
          format,
        });
        const snapshotId = registerReportSnapshot(snapshot);
        setExportSheetVisible(false);
        safePush(router, {
          pathname: '/reports/preview',
          params: { id: snapshotId },
        });
      } catch (err) {
        toast.error(
          'Preview Failed',
          parseAppError(err, 'Could not prepare site accounts report.').message,
        );
      } finally {
        exportingRef.current = false;
        setExporting(false);
      }
    },
    [
      exporting,
      onFetchExportEntries,
      filteredExportEntries,
      fullExportEntries,
      siteId,
      siteName,
      filters,
      budgetSummary,
      summary,
    ],
  );

  const renderSummaryHeader = useCallback(() => {
    if (!summary) return null;
    return (
      <SiteAccountsSummaryCard
        summary={summary}
        budgetSummary={budgetSummary}
        isCached={isCached}
        cachedAt={cachedAt}
        onRetry={onRetry}
        showOverallHeader={activeSubTab === 'all'}
        filteredSummary={filteredSummary}
      />
    );
  }, [summary, budgetSummary, isCached, cachedAt, onRetry, activeSubTab, filteredSummary]);

  const stickyControlsNode = useMemo(
    () => (
      <SiteAccountsStickyControls
        activeSubTab={activeSubTab}
        onSelectSubTab={handleSelectSubTab}
        searchQuery={searchQuery}
        onSearchQueryChange={onSearchQueryChange}
        activeFacetCount={activeFacetCount}
        canExport={fullExportEntries.length > 0}
        onOpenFilters={handleOpenFilters}
        onOpenExport={handleOpenExport}
      />
    ),
    [
      activeSubTab,
      handleSelectSubTab,
      searchQuery,
      onSearchQueryChange,
      activeFacetCount,
      fullExportEntries.length,
      handleOpenFilters,
      handleOpenExport,
    ],
  );

  const listData = useMemo<AccountsListRow[]>(() => {
    const items: AccountsListRow[] = [];

    if (filteredSummary) {
      items.push({ type: 'filtered-summary', id: '__filtered_summary__' });
    }

    if (rows.length > 0) {
      items.push({ type: 'ledger-heading', id: '__ledger_heading__' });
      items.push(...rows);
    } else {
      items.push({ type: 'empty', id: '__empty__' });
    }

    return items;
  }, [filteredSummary, rows]);

  const renderItem = useCallback(
    ({ item }: { item: AccountsListRow }) => {
      if (item.type === 'filtered-summary' && filteredSummary) {
        return (
          <SiteAccountsFilteredSummary
            filteredSummary={filteredSummary}
            activeFilterChips={activeFilterChips}
            onResetFilters={onResetFilters}
          />
        );
      }

      if (item.type === 'ledger-heading') {
        return (
          <View className="px-screen-x mt-smd flex-row items-center justify-between">
            <Text className="text-form-label text-foreground">
              {filteredSummary ? 'Matching Entries' : 'Accounts Ledger'}
            </Text>
            <Text className="text-caption text-foreground-secondary">
              {totalEntriesCount} {totalEntriesCount === 1 ? 'entry' : 'entries'}
            </Text>
          </View>
        );
      }

      if (item.type === 'empty') {
        return (
          <View className="px-screen-x">
            <SiteAccountsEmptyState
              error={error}
              hasActiveFilters={hasActiveFilters}
              siteName={siteName}
              onRetry={onRetry}
              onResetFilters={onResetFilters}
            />
          </View>
        );
      }

      if (item.type === 'header') {
        return (
          <View className="px-screen-x">
            <View className="px-smd py-sm mt-smd bg-surface-muted rounded-t-md border border-b-0 border-border">
              <Text className="text-caption font-bold text-foreground">{item.label}</Text>
            </View>
          </View>
        );
      }

      if (item.type !== 'entry') {
        return null;
      }

      const isLastInGroup = Boolean(item.isLastInGroup);

      return (
        <View className="px-screen-x">
          <View
            className={cn(
              'border-l border-r border-border overflow-hidden',
              isLastInGroup && 'border-b rounded-b-md',
            )}
          >
            <SiteAccountLedgerRow
              item={item.item}
              isSiteReadOnly={isSiteReadOnly}
              settlements={settlements}
              allocatedAdvanceIds={allocatedAdvanceIds}
              isLastInGroup={isLastInGroup}
              onViewDetails={setDetailsEntry}
              onEdit={onEditEntry}
              onDelete={onRequestDeleteEntry}
              onReverseSettlement={onReverseSettlement}
            />
          </View>
        </View>
      );
    },
    [
      filteredSummary,
      activeFilterChips,
      onResetFilters,
      totalEntriesCount,
      error,
      hasActiveFilters,
      siteName,
      onRetry,
      isSiteReadOnly,
      settlements,
      allocatedAdvanceIds,
      onEditEntry,
      onRequestDeleteEntry,
      onReverseSettlement,
    ],
  );

  const renderFooter = useCallback(() => {
    if (!hasMore) {
      return <View className="h-md" />;
    }

    return (
      <View className="px-screen-x items-center py-md">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Load more account entries"
          onPress={onLoadMore}
          className="px-md py-sm rounded-full border border-border-strong bg-surface active:opacity-pressed"
        >
          <Text className="text-caption font-semibold text-brand">
            Showing {entries.length} of {totalEntriesCount} · Load more
          </Text>
        </Pressable>
      </View>
    );
  }, [hasMore, onLoadMore, entries.length, totalEntriesCount]);

  if (loading && !summary && entries.length === 0) {
    return (
      <View className="flex-1 px-screen-x pt-md">
        <SiteCostCashTabSkeleton />
      </View>
    );
  }

  const summaryHeaderNode = renderSummaryHeader();

  return (
    <View className="flex-1">
      {summaryHeaderNode ? (
        <Animated.View style={summaryClipStyle}>
          <Animated.View
            onLayout={handleSummaryLayout}
            style={summaryTranslateStyle}
            className="px-screen-x pt-smd pb-0"
          >
            {summaryHeaderNode}
          </Animated.View>
        </Animated.View>
      ) : null}

      {stickyControlsNode}

      <View style={{ flex: 1, display: activeSubTab === 'all' ? 'flex' : 'none' }}>
        <FlatList
          data={listData}
          keyExtractor={(row) => row.id}
          renderItem={renderItem}
          onScroll={handleAllEntriesScroll}
          scrollEventThrottle={16}
          ListFooterComponent={renderFooter}
          onEndReached={hasMore ? onLoadMore : undefined}
          onEndReachedThreshold={0.35}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={5}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="none"
          showsVerticalScrollIndicator={false}
          contentContainerClassName="pb-2xl"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={theme.brand}
              colors={[theme.brand]}
            />
          }
        />
      </View>

      {(hasVisitedWeekly || activeSubTab === 'weekly') && siteId ? (
        <View style={{ flex: 1, display: activeSubTab === 'weekly' ? 'flex' : 'none' }}>
          <SiteWeeklySalaryView
            key={siteId}
            siteId={siteId}
            siteName={siteName}
            siteLocation={siteLocation}
            isSiteReadOnly={isSiteReadOnly}
            active={activeSubTab === 'weekly'}
            cachedLaborHistory={cachedLaborHistory}
            cachedSettlements={memoizedSettlements}
            exportSheetVisible={weeklyExportSheetVisible}
            onCloseExportSheet={onCloseWeeklyExportSheet ?? NOOP}
            onExportAvailabilityChange={onWeeklyExportAvailabilityChange}
            onScrollOffsetChange={handleWeeklyScroll}
          />
        </View>
      ) : null}

      {filterSheetVisible ? (
        <SiteAccountsFilterSheet
          visible={filterSheetVisible}
          filters={filters}
          onClose={handleCloseFilterSheet}
          onApply={onApplyFilters}
          onResetAll={onResetFilters}
        />
      ) : null}

      {exportSheetVisible ? (
        <SiteAccountsExportSheet
          visible={exportSheetVisible}
          siteName={siteName}
          hasActiveFilters={hasActiveFilters}
          allCount={allEntriesCount ?? fullExportEntries.length}
          filteredCount={totalEntriesCount}
          exporting={exporting}
          onClose={handleCloseExportSheetModal}
          onExport={(scope, format) => void handleExport(scope, format)}
        />
      ) : null}

      {detailsEntry ? (
        <SiteAccountEntryDetailsSheet
          visible
          item={detailsEntry}
          siteName={siteName}
          capabilities={getLedgerEntryCapabilities(detailsEntry, {
            isSiteReadOnly,
            settlements,
            allocatedAdvanceIds,
          })}
          onClose={handleCloseDetailsSheet}
          onEdit={onEditEntry}
          onDelete={onRequestDeleteEntry}
          onReverseSettlement={onReverseSettlement}
        />
      ) : null}
    </View>
  );
});
