import React, { useMemo, useCallback, useState } from 'react';
import {
  View,
  FlatList,
  RefreshControl,
  Pressable,
  Keyboard,
} from 'react-native';
import {
  BookOpen,
  Download,
  RotateCcw,
  SearchX,
  SlidersHorizontal,
} from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { Card } from '@/components/primitives/card';
import { useTheme } from '@/hooks/use-theme';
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
import type { BudgetSummary } from '@/lib/finance';
import { SearchBar } from '@/components/ui/SearchBar';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { SiteCostCashTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { SiteAccountLedgerRow } from './SiteAccountLedgerRow';
import { SiteAccountsFilterSheet } from './SiteAccountsFilterSheet';
import { SiteAccountsExportSheet } from './SiteAccountsExportSheet';
import { exportHtmlAsPdf, exportRowsAsCsv } from '@/lib/exportUtils';
import {
  buildSiteAccountsExportFilename,
  buildSiteAccountsReportCsv,
  buildSiteAccountsReportPdfHtml,
  prepareSiteAccountsReportData,
  type SiteAccountsExportFormat,
  type SiteAccountsExportScope,
} from '@/lib/siteAccountsReport';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

interface SiteAccountsTabProps {
  siteId?: string;
  siteName: string;
  isSiteReadOnly?: boolean;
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
  onAddExpense?: () => void;
  onEditEntry: (item: UnifiedLedgerItem) => void;
  onRequestDeleteEntry: (item: UnifiedLedgerItem) => void;
}

export function SiteAccountsTab({
  siteId,
  siteName,
  isSiteReadOnly = false,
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
  onEditEntry,
  onRequestDeleteEntry,
}: SiteAccountsTabProps) {
  const theme = useTheme();
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [exportSheetVisible, setExportSheetVisible] = useState(false);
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

  const handleExport = useCallback(
    async (scope: SiteAccountsExportScope, format: SiteAccountsExportFormat) => {
      if (exportingRef.current || exporting) return;
      exportingRef.current = true;
      setExporting(true);
      try {
        const sourceEntries =
          scope === 'filtered' ? filteredExportEntries : fullExportEntries;
        const reportData = prepareSiteAccountsReportData({
          siteId,
          siteName,
          scope,
          filters,
          entries: sourceEntries,
        });

        if (format === 'pdf') {
          const html = buildSiteAccountsReportPdfHtml(reportData);
          const filename = buildSiteAccountsExportFilename(
            reportData.siteName,
            scope,
            reportData.dateRangeLabel,
          );
          await exportHtmlAsPdf(html, filename);
        } else {
          const csv = buildSiteAccountsReportCsv(reportData);
          await exportRowsAsCsv(csv.headers, csv.rows, csv.filenameBase);
          toast.success('Excel (CSV) Exported', 'Site accounts report ready to share.');
        }
        setExportSheetVisible(false);
      } catch (err) {
        toast.error(
          'Export Failed',
          parseAppError(err, 'Could not export site accounts.').message,
        );
      } finally {
        exportingRef.current = false;
        setExporting(false);
      }
    },
    [exporting, filteredExportEntries, fullExportEntries, siteId, siteName, filters],
  );

  const renderHeader = useCallback(() => {
    if (!summary) return null;

    const projectBudgetValue = budgetSummary?.totalBudget ?? summary.budget.projectBudget;
    const totalExpenseValue = budgetSummary?.totalSpent ?? summary.projectCost.total;
    const remainingBudgetValue =
      budgetSummary?.remainingBudget ?? summary.budget.remainingBudget;
    const isOverBudget = remainingBudgetValue < 0;
    const rawUsagePercent =
      projectBudgetValue > 0
        ? (totalExpenseValue / projectBudgetValue) * 100
        : totalExpenseValue > 0
          ? 100
          : 0;
    const progressPercent = Math.min(100, Math.max(0, rawUsagePercent));
    const progressColor = isOverBudget
      ? theme.error
      : rawUsagePercent >= 80
        ? theme.warning
        : theme.brand;

    return (
      <View className="gap-smd mb-xs">
        {isCached && cachedAt ? (
          <OfflineIndicator lastUpdated={cachedAt} onRetry={onRetry} />
        ) : null}

        <Card className="p-0 gap-0 overflow-hidden shadow-none">
          {filteredSummary ? (
            <View className="flex-row items-center justify-between px-md py-xs bg-surface-muted border-b border-border-subtle">
              <Text className="text-label font-bold text-foreground-secondary uppercase tracking-wider">
                Overall Site Summary
              </Text>
              <Text className="text-label font-normal text-muted">All site records</Text>
            </View>
          ) : null}

          <View className="px-md py-smd border-b border-border-subtle gap-sm">
            <View className="flex-row items-center justify-between gap-sm">
              <View className="flex-1 gap-0.5">
                <Text className="text-caption text-foreground-secondary">Project Budget</Text>
                <Money
                  amount={projectBudgetValue}
                  className="text-financial-large text-foreground"
                />
              </View>
              <View
                className={cn(
                  'px-sm py-xs rounded-full border',
                  isOverBudget
                    ? 'bg-error-bg border-error'
                    : 'bg-brand-bg border-border',
                )}
              >
                <Text
                  className={cn(
                    'text-label font-bold',
                    isOverBudget ? 'text-error' : 'text-brand',
                  )}
                >
                  {isOverBudget
                    ? 'Over Budget'
                    : `${Math.round(rawUsagePercent)}% used`}
                </Text>
              </View>
            </View>

            <View className="h-1.5 rounded-full bg-surface-muted overflow-hidden">
              <View
                className="h-full rounded-full"
                style={{
                  width: `${progressPercent}%`,
                  backgroundColor: progressColor,
                }}
              />
            </View>
          </View>

          <View className="flex-row">
            <View className="w-1/2 px-md py-smd gap-0.5 border-r border-border-subtle">
              <Text className="text-caption text-foreground-secondary">Total Expense</Text>
              <Money
                amount={totalExpenseValue}
                className="text-financial-medium text-error"
              />
            </View>
            <View className="w-1/2 px-md py-smd gap-0.5">
              <Text className="text-caption text-foreground-secondary">
                {isOverBudget ? 'Over Budget By' : 'Remaining Budget'}
              </Text>
              <Money
                amount={isOverBudget ? Math.abs(remainingBudgetValue) : remainingBudgetValue}
                className={cn(
                  'text-financial-medium',
                  isOverBudget ? 'text-error' : 'text-success',
                )}
              />
            </View>
          </View>
        </Card>

        {filteredSummary ? (
          <View className="bg-brand-bg border border-border-strong rounded-card px-md py-smd gap-xs">
            <View className="flex-row items-center justify-between gap-sm">
              <View className="flex-row items-center gap-xs flex-1">
                <Text className="text-caption font-bold text-brand">Filtered Results</Text>
                <View className="bg-surface rounded-full px-sm py-0.5 border border-border">
                  <Text className="text-label text-foreground">
                    {filteredSummary.matchingCount}{' '}
                    {filteredSummary.matchingCount === 1 ? 'match' : 'matches'}
                  </Text>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reset Filters"
                onPress={onResetFilters}
                className="flex-row items-center gap-xs px-sm py-xs rounded-full bg-surface border border-border active:opacity-pressed"
              >
                <RotateCcw size={12} color={theme.brand} strokeWidth={2.2} />
                <Text className="text-label font-bold text-brand">Reset Filters</Text>
              </Pressable>
            </View>

            {activeFilterChips.length > 0 ? (
              <Text className="text-label font-medium text-foreground-secondary" numberOfLines={1}>
                {activeFilterChips.join(' · ')}
              </Text>
            ) : null}

            <View className="flex-row items-center justify-between bg-surface rounded-md border border-border py-xs px-sm mt-0.5">
              <Text className="text-caption font-semibold text-foreground-secondary">
                Filtered Total
              </Text>
              <Money
                amount={filteredSummary.expensesTotal}
                className="text-caption font-bold text-foreground"
              />
            </View>

            {filteredSummary.quantityTotalsByUnit.length > 0 ? (
              <View className="flex-row items-center flex-wrap gap-xs mt-0.5">
                <Text className="text-label text-foreground-secondary">Quantities:</Text>
                <View className="flex-row flex-wrap gap-xs">
                  {filteredSummary.quantityTotalsByUnit.map((q) => (
                    <View
                      key={q.unit.toLowerCase()}
                      className="bg-surface rounded-full border border-border px-sm py-0.5"
                    >
                      <Text className="text-label text-foreground">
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
          <View className="flex-row items-center justify-between mt-xs px-xs">
            <Text className="text-form-label text-foreground">
              {filteredSummary ? 'Matching Entries' : 'Accounts Ledger'}
            </Text>
            <Text className="text-caption text-foreground-secondary">
              {totalEntriesCount} {totalEntriesCount === 1 ? 'entry' : 'entries'}
            </Text>
          </View>
        ) : null}
      </View>
    );
  }, [
    summary,
    budgetSummary,
    isCached,
    cachedAt,
    onRetry,
    filteredSummary,
    onResetFilters,
    activeFilterChips,
    rows.length,
    totalEntriesCount,
    theme,
  ]);

  const renderItem = useCallback(
    ({ item, index }: { item: LedgerListRow; index: number }) => {
      if (item.type === 'header') {
        return (
          <View className="flex-row items-center justify-between px-smd py-sm mt-smd bg-surface-muted rounded-t-md border border-b-0 border-border">
            <Text className="text-caption font-bold text-foreground">{item.label}</Text>
            <Text className="text-label text-muted">
              {item.count} {item.count === 1 ? 'item' : 'items'}
            </Text>
          </View>
        );
      }

      const nextRow = rows[index + 1];
      const isLastInGroup = !nextRow || nextRow.type === 'header';

      return (
        <View
          className={cn(
            'border-l border-r border-border overflow-hidden',
            isLastInGroup && 'border-b rounded-b-md',
          )}
        >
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
        <View className="mt-sm bg-surface rounded-card border border-border p-sm">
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
        <View className="mt-sm bg-surface rounded-card border border-border p-sm">
          <EmptyState
            icon={<SearchX size={34} color={theme.textMuted} strokeWidth={1.8} />}
            title="No matching transactions"
            description="No entries match your search or selected filters. Try adjusting or resetting filters."
            actionLabel="Reset Filters"
            onAction={onResetFilters}
          />
        </View>
      );
    }

    return (
      <View className="mt-sm flex-row items-center gap-smd bg-surface rounded-card border border-border px-md py-smd">
        <View className="w-9 h-9 rounded-md bg-brand-bg items-center justify-center shrink-0">
          <BookOpen size={18} color={theme.brand} strokeWidth={2} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="text-body font-semibold text-foreground">
            No account entries yet
          </Text>
          <Text className="text-caption text-foreground-secondary">
            Use Payment In or Add Expense below to record {siteName} entries.
          </Text>
        </View>
      </View>
    );
  }, [error, onRetry, hasActiveFilters, onResetFilters, siteName, theme]);

  const renderFooter = useCallback(() => {
    if (!hasMore) {
      return <View className="h-md" />;
    }

    return (
      <View className="items-center py-md">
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

  return (
    <View className="flex-1">
      <View className="flex-row items-center gap-sm px-screen-x pt-smd pb-xs">
        <SearchBar
          value={searchQuery}
          onChangeText={onSearchQueryChange}
          placeholder="Search Cement, JCB, supplier..."
          className="flex-1 bg-surface"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            activeFacetCount > 0
              ? `Filter accounts, ${activeFacetCount} active`
              : 'Filter accounts'
          }
          onPress={handleOpenFilters}
          className={cn(
            'w-12 h-input-height rounded-input border border-border bg-surface items-center justify-center active:opacity-pressed',
            activeFacetCount > 0 && 'border-brand bg-brand-bg',
          )}
        >
          <SlidersHorizontal
            size={18}
            color={theme.brand}
            strokeWidth={2}
          />
          {activeFacetCount > 0 ? (
            <View className="absolute -top-1 -right-1 min-w-5 h-5 rounded-full bg-primary items-center justify-center px-xs">
              <Text className="text-label font-bold text-on-primary">{activeFacetCount}</Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Export site accounts report"
          disabled={fullExportEntries.length === 0}
          onPress={handleOpenExport}
          className={cn(
            'w-12 h-input-height rounded-input border border-border bg-surface items-center justify-center active:opacity-pressed',
            fullExportEntries.length === 0 && 'opacity-disabled',
          )}
        >
          <Download
            size={18}
            color={
              fullExportEntries.length === 0
                ? theme.textMuted
                : theme.brand
            }
            strokeWidth={2}
          />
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
        contentContainerClassName="px-screen-x pt-xs pb-2xl"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.brand}
            colors={[theme.brand]}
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

      <SiteAccountsExportSheet
        visible={exportSheetVisible}
        siteName={siteName}
        hasActiveFilters={hasActiveFilters}
        allCount={fullExportEntries.length}
        filteredCount={filteredExportEntries.length}
        exporting={exporting}
        onClose={() => setExportSheetVisible(false)}
        onExport={(scope, format) => void handleExport(scope, format)}
      />
    </View>
  );
}
