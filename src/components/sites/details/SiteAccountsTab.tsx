import React, { useMemo, useCallback, useState } from 'react';
import {
  View,
  FlatList,
  RefreshControl,
  Pressable,
  Keyboard,
} from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Text } from '@/components/primitives/text';
import { Card } from '@/components/primitives/card';
import { useTheme } from '@/hooks/use-theme';
import { formatCurrency, getFinancialToneClass } from '@/lib/finance';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';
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
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Money } from '@/components/ui/Money';
import { DonutChart } from '@/components/ui/DonutChart';
import type { BudgetSummary } from '@/lib/finance';
import { SearchBar } from '@/components/ui/SearchBar';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { SiteCostCashTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { SiteAccountLedgerRow } from './SiteAccountLedgerRow';
import { SiteAccountEntryDetailsSheet } from './SiteAccountEntryDetailsSheet';
import { SiteAccountsFilterSheet } from './SiteAccountsFilterSheet';
import { SiteAccountsExportSheet } from './SiteAccountsExportSheet';
import { SiteWeeklySalaryView } from './SiteWeeklySalaryView';
import { router } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { createSiteAccountsReportSnapshot, type ReportFormat } from '@/lib/reportExport';
import { registerReportSnapshot } from '@/lib/reportPreviewStore';
import { type SiteAccountsExportScope } from '@/lib/siteAccountsReport';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

export type AccountsSubTab = 'all' | 'weekly';

const ACCOUNTS_SUB_TABS = [
  {
    key: 'all' as const,
    label: 'All Entries',
    icon: (active: boolean) => (
      <AppIcon name="segmentAllEntries" size={IconSizes.sm} tone={active ? 'onPrimary' : 'secondary'} />
    ),
  },
  {
    key: 'weekly' as const,
    label: 'Weekly Salary',
    icon: (active: boolean) => (
      <AppIcon name="segmentWeeklySalary" size={IconSizes.sm} tone={active ? 'onPrimary' : 'secondary'} />
    ),
  },
];

type AccountsListRow =
  | { type: 'sticky-controls'; id: '__sticky_controls__' }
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
  onReverseSettlement?: (settlement: WeeklyLabourSettlementRow) => void;
}

export function SiteAccountsTab({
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
  onReverseSettlement,
}: SiteAccountsTabProps) {
  const theme = useTheme();
  const [internalSubTab, setInternalSubTab] = useState<AccountsSubTab>('all');
  const activeSubTab = subTab ?? internalSubTab;
  const [hasVisitedWeekly, setHasVisitedWeekly] = useState(activeSubTab === 'weekly');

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

  const handleExport = useCallback(
    async (scope: SiteAccountsExportScope, format: ReportFormat) => {
      if (exportingRef.current || exporting) return;
      exportingRef.current = true;
      setExporting(true);
      try {
        const sourceEntries =
          scope === 'filtered' ? filteredExportEntries : fullExportEntries;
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

    const projectBudgetValue = budgetSummary?.totalBudget ?? summary.budget.projectBudget;
    const totalExpenseValue = summary.paymentOut;
    const receivedAmountValue = summary.paymentIn;
    const balanceAmountValue = summary.balance;
    const rawUsagePercent =
      projectBudgetValue > 0 && totalExpenseValue > 0
        ? (totalExpenseValue / projectBudgetValue) * 100
        : 0;
    const isOverBudget = projectBudgetValue > 0 && totalExpenseValue > projectBudgetValue;
    const progressPercent = Math.min(100, Math.max(0, rawUsagePercent));
    const formattedUsagePercent = `${rawUsagePercent.toFixed(1)}%`;
    const progressColor = isOverBudget
      ? theme.error
      : rawUsagePercent >= 80
        ? theme.warning
        : theme.brand;
    const budgetRingData =
      progressPercent <= 0
        ? []
        : progressPercent >= 100
          ? [{ label: 'Used', value: 100, color: progressColor }]
          : [
              { label: 'Used', value: progressPercent, color: progressColor },
              { label: 'Remaining', value: 100 - progressPercent, color: theme.surfaceMuted },
            ];

    return (
      <View className="gap-smd">
        {isCached && cachedAt ? (
          <OfflineIndicator lastUpdated={cachedAt} onRetry={onRetry} />
        ) : null}

        <Card className="p-0 gap-0 overflow-hidden shadow-none">
          {activeSubTab === 'all' && filteredSummary ? (
            <View className="flex-row items-center justify-between px-md py-xs bg-surface-muted border-b border-border-subtle">
              <Text className="text-label font-bold text-foreground-secondary uppercase tracking-wider">
                Overall Site Summary
              </Text>
              <Text className="text-label font-normal text-muted">All site records</Text>
            </View>
          ) : null}

          <View className="flex-row items-center justify-between px-md py-smd border-b border-border-subtle">
            <View className="flex-row items-center gap-xs flex-1 min-w-0">
              <Text className="text-card-title font-bold text-heading">
                Financial Summary
              </Text>
              <HelpInfoButton
                helpId="site.accounts_summary"
                calculation={
                  {
                    heading: 'Cash Balance & Budget Used',
                    formula: 'Balance Amount = Received Amount − Total Expense',
                    rows: [
                      { label: 'Received Amount', value: formatCurrency(receivedAmountValue) },
                      {
                        label: 'Total Expense',
                        value: formatCurrency(totalExpenseValue),
                        operator: '−',
                      },
                      {
                        label: 'Balance Amount',
                        value: formatCurrency(balanceAmountValue),
                        operator: '=',
                        isResult: true,
                      },
                    ],
                    note: `Total Budget: ${formatCurrency(projectBudgetValue)} • ${formattedUsagePercent} Budget used • Planned Remaining: ${formatCurrency(summary.budget.remainingBudget)}`,
                  } satisfies HelpCalculationData
                }
                accessibilityLabel="Help for Financial Summary"
              />
            </View>
            <View className="w-7 h-7 rounded-sm bg-primary-bg items-center justify-center">
              <AppIcon name="balance" size={IconSizes.sm} tone="brand" />
            </View>
          </View>

          <View className="flex-row border-b border-border-subtle">
            <View className="w-1/2 px-md py-smd gap-xs border-r border-border-subtle min-w-0">
              <Text className="text-caption text-foreground-secondary" numberOfLines={1}>
                Total Budget
              </Text>
              <Money
                amount={projectBudgetValue}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.72}
                className="text-financial-medium text-heading"
              />
              <View className="flex-row items-center gap-xs pt-0.5">
                <DonutChart
                  data={budgetRingData}
                  totalValue={100}
                  size={18}
                  strokeWidth={3}
                  segmentGap={0}
                  emptyColor={theme.surfaceMuted}
                  showLegend={false}
                  showPercentage={false}
                />
                <Text
                  className={cn(
                    'text-label font-semibold tabular-nums flex-1',
                    isOverBudget ? 'text-error' : 'text-foreground-secondary',
                  )}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {formattedUsagePercent} Budget used
                </Text>
              </View>
            </View>

            <View className="w-1/2 px-md py-smd gap-xs bg-primary-bg min-w-0">
              <View className="flex-row items-center justify-between gap-xs">
                <Text className="text-caption text-primary font-semibold flex-1" numberOfLines={1}>
                  Balance Amount
                </Text>
                <AppIcon name="balance" size={IconSizes.sm} tone="brand" />
              </View>
              <Money
                amount={balanceAmountValue}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.72}
                className={cn(
                  'text-financial-medium',
                  getFinancialToneClass('balance', balanceAmountValue),
                )}
              />
              <View className="flex-row items-center pt-0.5 min-h-[18px]">
                <Text
                  className={cn(
                    'text-label font-semibold flex-1',
                    balanceAmountValue < 0 ? 'text-error' : 'text-foreground-secondary',
                  )}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {balanceAmountValue < 0 ? 'Balance shortfall' : 'Available balance'}
                </Text>
              </View>
            </View>
          </View>

          <View className="flex-row">
            <View className="w-1/2 px-md py-smd gap-xs border-r border-border-subtle min-w-0">
              <View className="flex-row items-center justify-between gap-xs">
                <Text className="text-caption text-foreground-secondary flex-1" numberOfLines={1}>
                  Received Amount
                </Text>
                <AppIcon name="received" size={IconSizes.sm} tone="success" />
              </View>
              <Money
                amount={receivedAmountValue}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.72}
                className={cn(
                  'text-financial-medium',
                  getFinancialToneClass('received', receivedAmountValue),
                )}
              />
            </View>

            <View className="w-1/2 px-md py-smd gap-xs min-w-0">
              <View className="flex-row items-center justify-between gap-xs">
                <Text className="text-caption text-foreground-secondary flex-1" numberOfLines={1}>
                  Total Expense
                </Text>
                <AppIcon name="expenseOutflow" size={IconSizes.sm} tone="error" />
              </View>
              <Money
                amount={totalExpenseValue}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.72}
                className={cn(
                  'text-financial-medium',
                  getFinancialToneClass('expense', totalExpenseValue),
                )}
              />
            </View>
          </View>
        </Card>
      </View>
    );
  }, [
    summary,
    budgetSummary,
    isCached,
    cachedAt,
    onRetry,
    activeSubTab,
    filteredSummary,
    theme,
  ]);

  const renderStickyControls = useCallback(
    () => (
      <View
        collapsable={false}
        className="bg-background px-screen-x pt-smd pb-smd gap-smd border-b border-border-subtle"
      >
        <View className="flex-row items-center gap-xs">
          <SegmentedControl
            options={ACCOUNTS_SUB_TABS}
            value={activeSubTab}
            onChange={handleSelectSubTab}
            className="flex-1"
          />
          <HelpInfoButton
            helpId="site.accounts_entries_vs_salary"
            accessibilityLabel="Help for All Entries and Weekly Salary"
          />
        </View>

        {activeSubTab === 'all' ? (
          <View className="flex-row items-center gap-sm">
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
              <AppIcon name="filter" size={IconSizes.md} tone="brand" />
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
              <AppIcon
                name="exportPdf"
                size={IconSizes.md}
                tone={fullExportEntries.length === 0 ? 'muted' : 'brand'}
              />
            </Pressable>
          </View>
        ) : null}
      </View>
    ),
    [
      activeSubTab,
      searchQuery,
      onSearchQueryChange,
      activeFacetCount,
      handleOpenFilters,
      handleOpenExport,
      fullExportEntries.length,
      handleSelectSubTab,
    ],
  );

  const renderListHeader = useCallback(() => {
    const summaryHeader = renderSummaryHeader();
    if (!summaryHeader) {
      return <View className="h-smd" />;
    }

    return <View className="px-screen-x pt-smd pb-0">{summaryHeader}</View>;
  }, [renderSummaryHeader]);

  const listData = useMemo<AccountsListRow[]>(() => {
    const items: AccountsListRow[] = [{ type: 'sticky-controls', id: '__sticky_controls__' }];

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

  const renderEmpty = useCallback(() => {
    if (error) {
      return (
        <View className="mt-smd bg-surface rounded-card border border-border p-sm">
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
        <View className="mt-smd bg-surface rounded-card border border-border p-sm">
          <EmptyState
            icon={<AppIcon name="searchEmpty" size={IconSizes.xl} tone="muted" />}
            title="No matching transactions"
            description="No entries match your search or selected filters. Try adjusting or resetting filters."
            actionLabel="Reset Filters"
            onAction={onResetFilters}
          />
        </View>
      );
    }

    return (
      <View className="mt-smd flex-row items-center gap-smd bg-surface rounded-card border border-border px-md py-smd">
        <View className="w-9 h-9 rounded-md bg-brand-bg items-center justify-center shrink-0">
          <AppIcon name="segmentAllEntries" size={IconSizes.md} tone="brand" />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="text-body font-semibold text-foreground">
            No account entries yet
          </Text>
          <Text className="text-caption text-foreground-secondary">
            Use Add Receipt or Add Expense below to record {siteName} entries.
          </Text>
        </View>
      </View>
    );
  }, [error, onRetry, hasActiveFilters, onResetFilters, siteName]);

  const renderItem = useCallback(
    ({ item }: { item: AccountsListRow }) => {
      if (item.type === 'sticky-controls') {
        return renderStickyControls();
      }

      if (item.type === 'filtered-summary' && filteredSummary) {
        return (
          <View className="px-screen-x mt-smd">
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
                  <AppIcon name="reset" size={IconSizes.xs} tone="brand" />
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
          </View>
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
        return <View className="px-screen-x">{renderEmpty()}</View>;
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
      renderStickyControls,
      filteredSummary,
      onResetFilters,
      activeFilterChips,
      totalEntriesCount,
      renderEmpty,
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

  return (
    <View className="flex-1">
      <View style={{ flex: 1, display: activeSubTab === 'all' ? 'flex' : 'none' }}>
        <FlatList
          data={listData}
          keyExtractor={(row) => row.id}
          renderItem={renderItem}
          ListHeaderComponent={renderListHeader}
          ListFooterComponent={renderFooter}
          stickyHeaderIndices={[1]}
          onEndReached={hasMore ? onLoadMore : undefined}
          onEndReachedThreshold={0.35}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={5}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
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
            active={activeSubTab === 'weekly'}
            cachedLaborHistory={cachedLaborHistory}
            cachedSettlements={memoizedSettlements}
            exportSheetVisible={weeklyExportSheetVisible}
            onCloseExportSheet={onCloseWeeklyExportSheet ?? (() => {})}
            onExportAvailabilityChange={onWeeklyExportAvailabilityChange}
            summaryHeaderComponent={renderSummaryHeader()}
            stickyHeaderComponent={renderStickyControls()}
          />
        </View>
      ) : null}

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

      <SiteAccountEntryDetailsSheet
        visible={Boolean(detailsEntry)}
        item={detailsEntry}
        siteName={siteName}
        capabilities={
          detailsEntry
            ? getLedgerEntryCapabilities(detailsEntry, {
                isSiteReadOnly,
                settlements,
                allocatedAdvanceIds,
              })
            : null
        }
        onClose={() => setDetailsEntry(null)}
        onEdit={onEditEntry}
        onDelete={onRequestDeleteEntry}
        onReverseSettlement={onReverseSettlement}
      />
    </View>
  );
}
