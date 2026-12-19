import React, { useMemo, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  View,
  RefreshControl,
  Pressable,
  Keyboard,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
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
import {
  SiteWeeklySalaryView,
  type WeeklyListRow,
} from './SiteWeeklySalaryView';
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
  onRequestAddAttendance?: (targetDate: string | null) => void;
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
  onRequestAddAttendance,
  onEditEntry,
  onRequestDeleteEntry,
  onReverseSettlement,
}: SiteAccountsTabProps) {
  const theme = useTheme();
  const [internalSubTab, setInternalSubTab] = useState<AccountsSubTab>('all');
  const activeSubTab = subTab ?? internalSubTab;
  const [hasVisitedWeekly, setHasVisitedWeekly] = useState(activeSubTab === 'weekly');

  const [summaryHeight, setSummaryHeight] = useState(0);
  const [stickyHeights, setStickyHeights] = useState<{ all: number; weekly: number }>({
    all: 0,
    weekly: 0,
  });

  const summaryHeightRef = useRef(0);
  const summaryHeightSV = useSharedValue(0);
  const collapseSV = useSharedValue(0);
  const activeTabSV = useSharedValue<AccountsSubTab>(activeSubTab);

  const allListRef = useRef<ComponentRef<typeof Animated.FlatList<AccountsListRow>> | null>(null);
  const weeklyListRef = useRef<ComponentRef<typeof Animated.FlatList<WeeklyListRow>> | null>(null);
  const scrollOffsetsRef = useRef<{ all: number; weekly: number }>({ all: 0, weekly: 0 });
  const contentHeightsRef = useRef<{ all: number; weekly: number }>({ all: 0, weekly: 0 });
  const viewportHeightsRef = useRef<{ all: number; weekly: number }>({ all: 0, weekly: 0 });
  const pendingWeeklySyncCollapseRef = useRef<number | null>(null);

  const recordAllScroll = useCallback((y: number) => {
    scrollOffsetsRef.current.all = y;
  }, []);

  const recordWeeklyScroll = useCallback((y: number) => {
    scrollOffsetsRef.current.weekly = y;
  }, []);

  const allScrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      'worklet';
      const y = Math.max(0, event.contentOffset.y);
      if (activeTabSV.value === 'all') {
        const maxCollapse = summaryHeightSV.value;
        collapseSV.value = maxCollapse > 0 ? Math.min(maxCollapse, y) : 0;
      }
      runOnJS(recordAllScroll)(y);
    },
  });

  const weeklyScrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      'worklet';
      const y = Math.max(0, event.contentOffset.y);
      if (activeTabSV.value === 'weekly') {
        const maxCollapse = summaryHeightSV.value;
        collapseSV.value = maxCollapse > 0 ? Math.min(maxCollapse, y) : 0;
      }
      runOnJS(recordWeeklyScroll)(y);
    },
  });

  useEffect(() => {
    activeTabSV.set(activeSubTab);
  }, [activeSubTab, activeTabSV]);

  useEffect(() => {
    scrollOffsetsRef.current = { all: 0, weekly: 0 };
    contentHeightsRef.current = { all: 0, weekly: 0 };
    pendingWeeklySyncCollapseRef.current = null;
    collapseSV.set(0);
    summaryHeightSV.set(0);
    summaryHeightRef.current = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId]);

  const handleSummaryLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      if (nextHeight > 0 && Math.abs(nextHeight - summaryHeightRef.current) > 0.5) {
        summaryHeightRef.current = nextHeight;
        summaryHeightSV.set(nextHeight);
        setSummaryHeight(nextHeight);
        const activeOffset = scrollOffsetsRef.current[activeTabSV.get()];
        collapseSV.set(Math.min(nextHeight, Math.max(0, activeOffset)));
      }
    },
    [summaryHeightSV, collapseSV, activeTabSV],
  );

  const handleStickyLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      if (nextHeight <= 0) return;
      const tab = activeTabSV.get();
      setStickyHeights((prev) =>
        Math.abs(prev[tab] - nextHeight) > 0.5 ? { ...prev, [tab]: nextHeight } : prev,
      );
    },
    [activeTabSV],
  );

  const applyPendingWeeklySync = useCallback(() => {
    const pendingCollapse = pendingWeeklySyncCollapseRef.current;
    if (pendingCollapse === null) return;
    const vh = viewportHeightsRef.current.weekly;
    const ch = contentHeightsRef.current.weekly;
    if (vh <= 0 || ch <= 0) return;

    pendingWeeklySyncCollapseRef.current = null;
    const maxScroll = Math.max(0, ch - vh);
    const targetOffset = Math.min(pendingCollapse, maxScroll);
    if (targetOffset > 0.5) {
      weeklyListRef.current?.scrollToOffset({ offset: targetOffset, animated: false });
      scrollOffsetsRef.current.weekly = targetOffset;
    }
    const maxCollapse = summaryHeightRef.current;
    collapseSV.set(maxCollapse > 0 ? Math.min(maxCollapse, targetOffset) : 0);
  }, [collapseSV]);

  const handleAllContentSizeChange = useCallback((_w: number, h: number) => {
    contentHeightsRef.current.all = h;
    const vh = viewportHeightsRef.current.all;
    if (vh > 0 && activeTabSV.get() === 'all') {
      const maxScroll = Math.max(0, h - vh);
      if (scrollOffsetsRef.current.all > maxScroll + 0.5) {
        scrollOffsetsRef.current.all = maxScroll;
        const maxCollapse = summaryHeightRef.current;
        collapseSV.set(maxCollapse > 0 ? Math.min(maxCollapse, maxScroll) : 0);
      }
    }
  }, [activeTabSV, collapseSV]);

  const handleAllListLayout = useCallback((e: LayoutChangeEvent) => {
    viewportHeightsRef.current.all = e.nativeEvent.layout.height;
  }, []);

  const handleWeeklyContentSizeChange = useCallback(
    (_w: number, h: number) => {
      contentHeightsRef.current.weekly = h;
      applyPendingWeeklySync();
      const vh = viewportHeightsRef.current.weekly;
      if (vh > 0 && activeTabSV.get() === 'weekly') {
        const maxScroll = Math.max(0, h - vh);
        if (scrollOffsetsRef.current.weekly > maxScroll + 0.5) {
          scrollOffsetsRef.current.weekly = maxScroll;
          const maxCollapse = summaryHeightRef.current;
          collapseSV.set(maxCollapse > 0 ? Math.min(maxCollapse, maxScroll) : 0);
        }
      }
    },
    [applyPendingWeeklySync, activeTabSV, collapseSV],
  );

  const handleWeeklyListLayout = useCallback(
    (e: LayoutChangeEvent) => {
      viewportHeightsRef.current.weekly = e.nativeEvent.layout.height;
      applyPendingWeeklySync();
    },
    [applyPendingWeeklySync],
  );

  const headerTranslateStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -collapseSV.value }],
  }));

  const memoizedSettlements = useMemo(
    () => (settlements ? [...settlements] : undefined),
    [settlements],
  );
  const handleSelectSubTab = useCallback(
    (next: AccountsSubTab) => {
      Keyboard.dismiss();
      if (next === activeSubTab) return;

      const maxCollapse = summaryHeightRef.current;
      const currentOffset = scrollOffsetsRef.current[activeSubTab];
      const currentCollapse =
        maxCollapse > 0 ? Math.min(maxCollapse, Math.max(0, currentOffset)) : 0;

      if (next === 'weekly' && !hasVisitedWeekly) {
        setHasVisitedWeekly(true);
        pendingWeeklySyncCollapseRef.current = currentCollapse;
        collapseSV.set(currentCollapse);
      } else {
        const currentTargetScroll = scrollOffsetsRef.current[next];
        const desiredOffset =
          currentCollapse < maxCollapse
            ? currentCollapse
            : currentTargetScroll >= maxCollapse
              ? currentTargetScroll
              : maxCollapse;

        const vh = viewportHeightsRef.current[next];
        const ch = contentHeightsRef.current[next];
        const hasMetrics = vh > 0 && ch > 0;
        const clampedOffset = hasMetrics
          ? Math.min(desiredOffset, Math.max(0, ch - vh))
          : desiredOffset;

        if (Math.abs(clampedOffset - currentTargetScroll) > 0.5) {
          if (next === 'all') {
            allListRef.current?.scrollToOffset({ offset: clampedOffset, animated: false });
          } else {
            weeklyListRef.current?.scrollToOffset({ offset: clampedOffset, animated: false });
          }
          scrollOffsetsRef.current[next] = clampedOffset;
        }

        collapseSV.set(maxCollapse > 0 ? Math.min(maxCollapse, clampedOffset) : 0);
      }

      activeTabSV.set(next);
      if (onSubTabChange) {
        onSubTabChange(next);
      } else {
        setInternalSubTab(next);
      }
    },
    [activeSubTab, hasVisitedWeekly, collapseSV, activeTabSV, onSubTabChange],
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

  const sharedSummaryHeaderNode = useMemo(() => {
    if (!summary) return null;
    return (
      <SiteAccountsSummaryCard
        summary={summary}
        budgetSummary={budgetSummary}
        isCached={isCached}
        cachedAt={cachedAt}
        onRetry={onRetry}
        showOverallHeader={activeSubTab === 'all'}
        filteredSummary={activeSubTab === 'all' ? filteredSummary : null}
      />
    );
  }, [summary, budgetSummary, isCached, cachedAt, onRetry, activeSubTab, filteredSummary]);

  const sharedStickyControlsNode = useMemo(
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

  const keyExtractor = useCallback((row: AccountsListRow) => row.id, []);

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

  const allPaddingTop = summaryHeight + stickyHeights.all;
  const weeklyPaddingTop = summaryHeight + (stickyHeights.weekly || stickyHeights.all);

  const allContentContainerStyle = useMemo(
    () => ({
      paddingTop: allPaddingTop,
      paddingBottom: 48,
    }),
    [allPaddingTop],
  );

  if (loading && !summary && entries.length === 0) {
    return (
      <View className="flex-1 px-screen-x pt-md">
        <SiteCostCashTabSkeleton />
      </View>
    );
  }

  return (
    <View className="flex-1 relative bg-background">
      <View
        pointerEvents={activeSubTab === 'all' ? 'auto' : 'none'}
        accessibilityElementsHidden={activeSubTab !== 'all'}
        importantForAccessibility={activeSubTab === 'all' ? 'yes' : 'no-hide-descendants'}
        className="bg-background"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          opacity: activeSubTab === 'all' ? 1 : 0,
          zIndex: activeSubTab === 'all' ? 1 : 0,
        }}
      >
        <Animated.FlatList
          ref={allListRef}
          data={listData}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          onScroll={allScrollHandler}
          onContentSizeChange={handleAllContentSizeChange}
          onLayout={handleAllListLayout}
          scrollEventThrottle={16}
          ListFooterComponent={renderFooter}
          onEndReached={hasMore ? onLoadMore : undefined}
          onEndReachedThreshold={0.35}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews={false}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="none"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={allContentContainerStyle}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              progressViewOffset={allPaddingTop}
              tintColor={theme.brand}
              colors={[theme.brand]}
            />
          }
        />
      </View>

      {(hasVisitedWeekly || activeSubTab === 'weekly') && siteId ? (
        <View
          pointerEvents={activeSubTab === 'weekly' ? 'auto' : 'none'}
          accessibilityElementsHidden={activeSubTab !== 'weekly'}
          importantForAccessibility={activeSubTab === 'weekly' ? 'yes' : 'no-hide-descendants'}
          className="bg-background"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            opacity: activeSubTab === 'weekly' ? 1 : 0,
            zIndex: activeSubTab === 'weekly' ? 1 : 0,
          }}
        >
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
            onRequestAddAttendance={onRequestAddAttendance}
            contentPaddingTop={weeklyPaddingTop}
            listRef={weeklyListRef}
            onScroll={weeklyScrollHandler}
            onContentSizeChange={handleWeeklyContentSizeChange}
            onListLayout={handleWeeklyListLayout}
            refreshProgressViewOffset={weeklyPaddingTop}
          />
        </View>
      ) : null}

      <Animated.View
        pointerEvents="box-none"
        style={[
          {
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 10,
          },
          headerTranslateStyle,
        ]}
      >
        {sharedSummaryHeaderNode ? (
          <View
            pointerEvents="box-none"
            collapsable={false}
            onLayout={handleSummaryLayout}
            className="px-screen-x pt-smd pb-0 bg-background"
          >
            {sharedSummaryHeaderNode}
          </View>
        ) : null}
        <View collapsable={false} onLayout={handleStickyLayout}>
          {sharedStickyControlsNode}
        </View>
      </Animated.View>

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
