import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Pressable,
  FlatList,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { SiteAccountEntryDetailsSheet } from '@/components/sites/details/SiteAccountEntryDetailsSheet';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SearchBar } from '@/components/ui/SearchBar';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { Button } from '@/components/ui/Button';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Money } from '@/components/ui/Money';
import { SkeletonBlock, SkeletonText } from '@/components/ui/LoadingSkeleton';
import { SearchResultsSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { useAuth } from '@/providers/AuthProvider';
import { useSites } from '@/hooks/useSites';
import { getExpensesWithCache, type ExpenseWithSite } from '@/services/expenses';
import { getMaterialsWithCache } from '@/services/materials';
import { fetchReportAllLaborRows, invalidateReportsCache } from '@/services/reports';
import type { MaterialRow, SiteLaborDailyRow } from '@/types/database';
import type { MaterialItem } from '@/types/dashboard';
import { formatCurrency } from '@/lib/finance';
import { formatDate, formatLocalDateStr, parseSafeDate } from '@/lib/dateUtils';
import {
  PeriodFilter,
  computeReportDateRange,
  validateReportDateRange,
} from '@/lib/reportsCalculations';
import {
  buildSmartSearchResults,
  groupReportEntriesByDate,
  type ReportListItem,
  type SmartSearchEntry,
} from '@/lib/smartSearch';
import { router } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { createSmartSearchReportSnapshot, type ReportFormat } from '@/lib/reportExport';
import { registerReportSnapshot } from '@/lib/reportPreviewStore';
import { dataSync } from '@/lib/dataSync';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { useTheme } from '@/hooks/use-theme';
import { IconSizes, Radius } from '@/constants/theme';
import { cn } from '@/lib/utils';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';

const PAGE_SIZE = 20;

const PERIOD_OPTIONS: { key: PeriodFilter; label: string }[] = [
  { key: 'all', label: 'All Time' },
  { key: 'daily', label: 'Today' },
  { key: 'weekly', label: 'This Week' },
  { key: 'monthly', label: 'This Month' },
  { key: 'custom', label: 'Custom Date Range' },
];

function formatShortDate(dateStr: string): string {
  const trimmed = (dateStr ?? '').trim();
  if (!trimmed) return '—';
  const parsed = parseSafeDate(trimmed);
  return parsed ? formatDate(parsed, 'dd MMM yyyy') : trimmed;
}

function formatSectionDateLabel(dateStr: string, todayStr: string, yesterdayStr: string): string {
  const trimmed = (dateStr ?? '').trim();
  if (!trimmed) return 'Unknown Date';
  const formatted = formatShortDate(trimmed);
  if (trimmed === todayStr) return `Today · ${formatted}`;
  if (trimmed === yesterdayStr) return `Yesterday · ${formatted}`;
  return formatted;
}

function formatEntryQuantity(quantity: number | null, unit: string | null): string | null {
  if (quantity === null || !Number.isFinite(quantity)) return null;
  const trimmedUnit = unit?.trim();
  return trimmedUnit ? `${quantity} ${trimmedUnit}` : String(quantity);
}

function toMaterialRow(item: MaterialItem, ownerId: string): MaterialRow {
  return {
    id: item.id,
    owner_id: ownerId,
    site_id: item.siteId,
    name: item.name,
    category: item.category,
    quantity: item.quantity,
    unit: item.unit,
    status: item.status,
    used: item.used,
    received: item.received,
    unit_price: item.unitPrice,
    total_cost: item.totalCost,
    supplier: item.supplier ?? null,
    remarks: item.remarks ?? null,
    purchase_date: item.purchaseDate ?? null,
    last_updated: item.createdAt ?? '',
    created_at: item.createdAt ?? '',
    updated_at: item.createdAt ?? '',
    deleted_at: null,
  };
}

function EntryIcon({ entryKind }: { entryKind: SmartSearchEntry['entryKind'] }) {
  if (entryKind === 'labour_wages') {
    return <AppIcon name="tabLabour" size={IconSizes.sm} tone="brand" />;
  }
  if (entryKind === 'material_purchase' || entryKind === 'material_legacy') {
    return <AppIcon name="materials" size={IconSizes.sm} tone="brand" />;
  }
  return <AppIcon name="receipt" size={IconSizes.sm} tone="brand" />;
}

export interface SmartSearchViewProps {
  showBack?: boolean;
  siteId?: string;
}

export function SmartSearchView({ showBack = false, siteId }: SmartSearchViewProps) {
  const theme = useTheme();
  const { userId } = useAuth();
  const { sites } = useSites();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [userSiteSelection, setUserSiteSelection] = useState<{ routeSiteId?: string; siteId: string } | null>(null);
  const userSiteId =
    userSiteSelection && userSiteSelection.routeSiteId === siteId ? userSiteSelection.siteId : '';
  const setSelectedSiteId = useCallback(
    (nextSiteId: string) => setUserSiteSelection({ routeSiteId: siteId, siteId: nextSiteId }),
    [siteId],
  );
  const selectedSiteId = userSiteId || siteId || 'all';
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [periodModalVisible, setPeriodModalVisible] = useState(false);

  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return formatLocalDateStr(d);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => formatLocalDateStr(new Date()));
  const [pickingDateFor, setPickingDateFor] = useState<'start' | 'end' | null>(null);

  const [expenses, setExpenses] = useState<ExpenseWithSite[]>([]);
  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [laborRows, setLaborRows] = useState<SiteLaborDailyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedEntry, setSelectedEntry] = useState<SmartSearchEntry | null>(null);
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [exporting, setExporting] = useState(false);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const exportingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 300ms debounce for search query
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const dateRangeValidation = useMemo(() => {
    if (period !== 'custom') return { valid: true };
    return validateReportDateRange(customStart, customEnd);
  }, [period, customStart, customEnd]);

  const dateRange = useMemo(
    () => computeReportDateRange(period, customStart, customEnd),
    [period, customStart, customEnd],
  );

  const sitesKey = useMemo(() => sites.map((s) => s.id).join(','), [sites]);
  const activeSiteIds = useMemo(() => new Set(sitesKey ? sitesKey.split(',') : []), [sitesKey]);

  const loadLedgerData = useCallback(
    async (forceRefresh = false) => {
      if (!userId) return;

      const myReqId = ++requestIdRef.current;
      if (!hasLoadedRef.current && !forceRefresh) {
        setLoading(true);
      }
      setSearchError(null);

      try {
        const [expensesRes, materialsRes, laborRes] = await Promise.all([
          getExpensesWithCache(undefined, userId, forceRefresh),
          getMaterialsWithCache(undefined, userId, forceRefresh),
          fetchReportAllLaborRows({ userId, activeSiteIds, forceRefresh }),
        ]);

        if (requestIdRef.current !== myReqId || !mountedRef.current) return;

        const resolvedOwnerId = expensesRes.data[0]?.owner_id ?? userId;
        setExpenses(
          expensesRes.data.filter(
            (e) => !e.deleted_at && (activeSiteIds.size === 0 || activeSiteIds.has(e.site_id)),
          ),
        );
        setMaterials(
          materialsRes.data
            .filter((m) => activeSiteIds.size === 0 || activeSiteIds.has(m.siteId))
            .map((m) => toMaterialRow(m, resolvedOwnerId)),
        );
        setLaborRows(
          laborRes.data.filter((l) => activeSiteIds.size === 0 || activeSiteIds.has(l.site_id)),
        );
        hasLoadedRef.current = true;
      } catch (err) {
        if (requestIdRef.current === myReqId && mountedRef.current) {
          setSearchError(
            parseAppError(err, 'Unable to load report records. Please try again.').message,
          );
        }
      } finally {
        if (requestIdRef.current === myReqId && mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [userId, activeSiteIds],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadLedgerData(false);
  }, [loadLedgerData]);

  useEffect(() => {
    const handleSync = () => {
      invalidateReportsCache(userId);
      void loadLedgerData(true);
    };
    const unsubMat = dataSync.subscribe('materials', handleSync);
    const unsubExp = dataSync.subscribe('expenses', handleSync);
    const unsubLab = dataSync.subscribe('site_labor', handleSync);
    const unsubSites = dataSync.subscribe('sites', handleSync);
    return () => {
      unsubMat();
      unsubExp();
      unsubLab();
      unsubSites();
    };
  }, [loadLedgerData, userId]);

  const onRefresh = async () => {
    setRefreshing(true);
    invalidateReportsCache(userId);
    await loadLedgerData(true);
    if (mountedRef.current) {
      setRefreshing(false);
    }
  };

  // Compute full filtered results & summary before pagination
  const searchResult = useMemo(
    () =>
      buildSmartSearchResults({
        sites,
        ownerId: userId,
        selectedSiteId,
        dateRange,
        searchQuery: debouncedQuery,
        expenses,
        materials,
        laborRows,
      }),
    [sites, userId, selectedSiteId, dateRange, debouncedQuery, expenses, materials, laborRows],
  );

  // Scoped pagination resets automatically when filters/query change
  const filterKey = `${selectedSiteId}::${dateRange.isAllTime ? 'all' : `${dateRange.start}_${dateRange.end}`}::${debouncedQuery}`;
  const [pageState, setPageState] = useState({ key: '', count: PAGE_SIZE });
  const visibleCount = pageState.key === filterKey ? pageState.count : PAGE_SIZE;

  const visibleEntries = useMemo(
    () => searchResult.entries.slice(0, visibleCount),
    [searchResult.entries, visibleCount],
  );
  const groupedListItems = useMemo(
    () => groupReportEntriesByDate(visibleEntries),
    [visibleEntries],
  );
  const hasMore = searchResult.entries.length > visibleCount;

  const todayDateStr = formatLocalDateStr(new Date());
  const yesterdayDateStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return formatLocalDateStr(d);
  }, []);

  const loadMoreResults = useCallback(() => {
    if (!hasMore) return;
    setPageState({ key: filterKey, count: visibleCount + PAGE_SIZE });
  }, [hasMore, filterKey, visibleCount]);

  const currentPeriodLabel = PERIOD_OPTIONS.find((p) => p.key === period)?.label || 'All Time';
  const selectedSiteLabel =
    selectedSiteId === 'all'
      ? 'All Sites'
      : sites.find((s) => s.id === selectedSiteId)?.name || 'Selected Site';

  const handleExport = async (format: ReportFormat) => {
    if (exportingRef.current || exporting || searchResult.matchingCount === 0) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const snapshot = createSmartSearchReportSnapshot({
        format,
        result: searchResult,
        meta: {
          searchQuery: debouncedQuery,
          siteLabel: selectedSiteLabel,
          dateRange,
        },
      });
      const snapshotId = registerReportSnapshot(snapshot);
      if (mountedRef.current) {
        setExportModalVisible(false);
      }
      safePush(router, {
        pathname: '/reports/preview',
        params: { id: snapshotId },
      });
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Preview Failed',
          parseAppError(err, 'Could not prepare report preview.').message,
          undefined,
          `reports-export-err:${Date.now()}`,
        );
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) {
        setExporting(false);
      }
    }
  };

  const effectiveSearchError =
    period === 'custom' && !dateRangeValidation.valid
      ? dateRangeValidation.error || 'Start date cannot be after end date.'
      : searchError;

  const searchKeyExtractor = useCallback((item: ReportListItem) => item.id, []);

  const renderSearchItem = useCallback(
    ({ item }: { item: ReportListItem }) => {
      if (item.type === 'header') {
        return (
          <View className="flex-row items-center justify-between pt-sm pb-xs px-xs">
            <Text className="text-label text-foreground-secondary" numberOfLines={1}>
              {formatSectionDateLabel(item.date, todayDateStr, yesterdayDateStr)}
            </Text>
            <Text className="text-caption text-muted tabular-nums">
              {item.count} {item.count === 1 ? 'entry' : 'entries'}
            </Text>
          </View>
        );
      }

      const entry = item.entry;
      const quantityLabel = formatEntryQuantity(entry.quantity, entry.unit);
      const hasMeta = Boolean(entry.sellerName || quantityLabel);

      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`View details for ${entry.description}`}
          onPress={() => setSelectedEntry(entry)}
          className="flex-row items-center gap-smd bg-surface rounded-card p-smd border border-border active:opacity-pressed"
        >
          <View className="w-touch-compact h-touch-compact rounded-sm bg-brand-bg items-center justify-center shrink-0">
            <EntryIcon entryKind={entry.entryKind} />
          </View>

          <View className="flex-1 gap-0.5 min-w-0">
            <Text className="text-card-title text-foreground" numberOfLines={2}>
              {entry.description}
            </Text>

            <View className="flex-row items-start gap-xs">
              <AppIcon name="location" size={IconSizes.xs} tone="brand" />
              <Text className="text-caption font-semibold text-brand flex-1">
                {entry.siteName}
              </Text>
            </View>

            {hasMeta ? (
              <View className="flex-row flex-wrap items-center gap-x-sm gap-y-0.5">
                {entry.sellerName ? (
                  <View className="flex-row items-center gap-xs shrink min-w-0">
                    <AppIcon name="supplier" size={IconSizes.xs} tone="secondary" />
                    <Text className="text-caption text-foreground-secondary shrink" numberOfLines={1}>
                      {entry.sellerName}
                    </Text>
                  </View>
                ) : null}
                {quantityLabel ? (
                  <Text className="text-caption text-foreground-secondary shrink-0">
                    {entry.sellerName ? `· ${quantityLabel}` : quantityLabel}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>

          <View className="flex-row items-center gap-xs shrink-0">
            <Money amount={entry.amount} className="text-card-title font-bold text-brand" />
            <AppIcon name="next" size={IconSizes.sm} tone="muted" />
          </View>
        </Pressable>
      );
    },
    [todayDateStr, yesterdayDateStr],
  );

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Reports"
        subtitle="Expenses, materials & daily labour across sites"
        showBack={showBack}
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <View className="px-screen-x py-sm gap-sm bg-background border-b border-border">
          <SearchBar
            value={query}
            onChangeText={setQuery}
            placeholder="Search description, seller, or site..."
            onClear={() => setQuery('')}
          />

          <View className="flex-row items-center gap-sm">
            <View className="flex-1">
              <SiteSelectorBar
                sites={sites}
                selectedSiteId={selectedSiteId}
                onSelectSite={setSelectedSiteId}
                allowAll={true}
                allLabel="All Sites"
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Select period, currently ${currentPeriodLabel}`}
              onPress={() => setPeriodModalVisible(true)}
              className="flex-row items-center gap-1.5 px-smd h-touch-min rounded-md bg-surface border border-border active:opacity-75"
            >
              <AppIcon name="calendar" size={IconSizes.sm} tone="brand" />
              <Text className="text-caption font-bold text-foreground">{currentPeriodLabel}</Text>
              <AppIcon name="expand" size={IconSizes.sm} tone="brand" />
            </Pressable>
          </View>

          {period === 'custom' && (
            <View className="flex-row gap-sm">
              <Pressable
                onPress={() => setPickingDateFor('start')}
                className="flex-1 flex-row items-center justify-center gap-1.5 h-touch-compact rounded-sm bg-surface border border-border active:opacity-75"
              >
                <AppIcon name="calendar" size={IconSizes.xs} tone="brand" />
                <Text className="text-caption font-semibold text-foreground">From: {customStart}</Text>
              </Pressable>
              <Pressable
                onPress={() => setPickingDateFor('end')}
                className="flex-1 flex-row items-center justify-center gap-1.5 h-touch-compact rounded-sm bg-surface border border-border active:opacity-75"
              >
                <AppIcon name="calendar" size={IconSizes.xs} tone="brand" />
                <Text className="text-caption font-semibold text-foreground">To: {customEnd}</Text>
              </Pressable>
            </View>
          )}
        </View>

        <View className="flex-1">
          {loading && !refreshing ? (
            <SearchResultsSkeleton count={5} />
          ) : effectiveSearchError ? (
            <ErrorState
              title="Unable to load reports"
              message={effectiveSearchError}
              onRetry={() => void loadLedgerData(true)}
            />
          ) : (
            <FlatList
              data={groupedListItems}
              keyExtractor={searchKeyExtractor}
              initialNumToRender={12}
              maxToRenderPerBatch={10}
              windowSize={5}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerClassName="px-screen-x pt-xs pb-lg gap-sm"
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={theme.primary}
                  colors={[theme.primary]}
                />
              }
              onEndReached={loadMoreResults}
              onEndReachedThreshold={0.4}
              renderItem={renderSearchItem}
              ListEmptyComponent={
                <EmptyState
                  title="No matching records"
                  description={
                    debouncedQuery
                      ? `No records matched "${debouncedQuery}".`
                      : 'Try adjusting your search or site/date filters.'
                  }
                />
              }
            />
          )}
        </View>

        <BottomActionBar aboveTabBar className="items-center justify-between">
          <View className="flex-1 min-w-0">
            {loading && !refreshing ? (
              <View className="gap-1.5">
                <SkeletonBlock width={120} height={24} borderRadius={Radius.xs} />
                <SkeletonText width={96} height={12} />
              </View>
            ) : (
              <>
                <Money
                  amount={searchResult.totalAmount}
                  className="text-financial-large font-bold text-brand"
                />
                <View className="flex-row items-center gap-xs">
                  <Text className="text-caption text-foreground-secondary shrink" numberOfLines={1}>
                    Total · {searchResult.matchingCount}{' '}
                    {searchResult.matchingCount === 1 ? 'entry' : 'entries'}
                  </Text>
                  <HelpInfoButton
                    helpId="reports.filters_and_export"
                    calculation={
                      {
                        heading: 'Filtered Report Scope',
                        formula: 'Filtered Total = Sum of matching entries',
                        rows: [
                          {
                            label: 'Site Scope',
                            value:
                              selectedSiteId === 'all'
                                ? 'All Sites'
                                : sites.find((s) => s.id === selectedSiteId)?.name ?? 'Selected Site',
                          },
                          {
                            label: 'Period',
                            value:
                              PERIOD_OPTIONS.find((p) => p.key === period)?.label ?? 'All Time',
                          },
                          {
                            label: 'Matching Records',
                            value: String(searchResult.matchingCount),
                          },
                          {
                            label: 'Filtered Total',
                            value: formatCurrency(searchResult.totalAmount),
                            operator: '=',
                            isResult: true,
                          },
                        ],
                      } satisfies HelpCalculationData
                    }
                    accessibilityLabel="Help for Reports totals and export scope"
                  />
                </View>
              </>
            )}
          </View>
          <Button
            title="Export"
            variant="primary"
            onPress={() => setExportModalVisible(true)}
            disabled={loading || searchResult.matchingCount === 0}
            icon={<AppIcon name="exportPdf" size={IconSizes.sm} tone="onPrimary" />}
            className="shrink-0"
          />
        </BottomActionBar>
      </KeyboardAvoidingView>

      {/* Read-only Entry Details Popup */}
      <SiteAccountEntryDetailsSheet
        visible={Boolean(selectedEntry)}
        item={
          selectedEntry
            ? ({
                id: selectedEntry.id,
                source: selectedEntry.id.startsWith('site_labor_daily:')
                  ? 'site_labor_daily'
                  : selectedEntry.id.startsWith('materials:')
                    ? 'materials'
                    : 'expenses',
                sourceId: selectedEntry.id.includes(':')
                  ? selectedEntry.id.slice(selectedEntry.id.indexOf(':') + 1)
                  : selectedEntry.id,
                siteId: selectedEntry.siteId,
                ownerId: selectedEntry.ownerId,
                date: selectedEntry.date,
                description: selectedEntry.description,
                entryKind: selectedEntry.entryKind,
                entryMode:
                  selectedEntry.quantity !== null && selectedEntry.rate !== null
                    ? 'quantity_rate'
                    : 'lump_sum',
                quantity: selectedEntry.quantity,
                unit: selectedEntry.unit,
                rate: selectedEntry.rate,
                amount: selectedEntry.amount,
                supplierName: selectedEntry.sellerName,
                category: null,
                cashImpact: 'none',
                cashAmount: 0,
                costImpact: selectedEntry.amount,
                isHistoricalLegacy: selectedEntry.id.startsWith('materials:') || selectedEntry.id.startsWith('site_labor_daily:'),
                deduplicatedReason: null,
              } satisfies UnifiedLedgerItem)
            : null
        }
        siteName={selectedEntry?.siteName}
        readOnly
        onClose={() => setSelectedEntry(null)}
      />

      {/* Export Format Selection Popup */}
      <BottomSheetModal
        visible={exportModalVisible}
        title="Export Report"
        onClose={() => setExportModalVisible(false)}
        closeAccessibilityLabel="Close export options"
        dismissible={!exporting}
        dismissOnBackdropPress={!exporting}
      >
        <View className="gap-md pb-sm">
          <Text className="text-secondary text-foreground-secondary">
            {searchResult.matchingCount}{' '}
            {searchResult.matchingCount === 1 ? 'entry' : 'entries'} • Total:{' '}
            {formatCurrency(searchResult.totalAmount)}
          </Text>
          <Text variant="muted" className="text-center text-foreground-secondary -mt-xs">
            Includes only records matching your active search and filters.
          </Text>
          <View className="flex-row gap-sm">
            <Button
              title={exporting ? 'Preparing...' : 'Export PDF'}
              variant="outline"
              onPress={() => void handleExport('pdf')}
              disabled={exporting}
              icon={<AppIcon name="exportPdf" size={IconSizes.sm} tone="brand" />}
              className="flex-1"
            />
            <Button
              title={exporting ? 'Preparing...' : 'Export Excel'}
              onPress={() => void handleExport('xlsx')}
              disabled={exporting}
              icon={<AppIcon name="exportExcel" size={IconSizes.sm} tone="onPrimary" />}
              className="flex-1"
            />
          </View>
        </View>
      </BottomSheetModal>

      {/* Custom Date Picker Modal */}
      <BottomSheetModal
        visible={Boolean(pickingDateFor)}
        title={pickingDateFor === 'start' ? 'Select Start Date' : 'Select End Date'}
        onClose={() => setPickingDateFor(null)}
        closeAccessibilityLabel="Close date picker"
        maxHeight="85%"
        keyboardAware={false}
      >
        <View className="py-sm">
          <DateTimePicker
            mode="single"
            date={dayjs(pickingDateFor === 'start' ? customStart : customEnd).toDate()}
            onChange={(p) => {
              if (p.date) {
                const formatted = dayjs(p.date).format('YYYY-MM-DD');
                if (pickingDateFor === 'start') setCustomStart(formatted);
                else setCustomEnd(formatted);
                setPickingDateFor(null);
              }
            }}
            styles={datePickerStyles}
          />
        </View>
        <View className="pt-sm">
          <Button
            title="Done"
            onPress={() => setPickingDateFor(null)}
            icon={<AppIcon name="confirm" size={IconSizes.sm} tone="onPrimary" />}
            fullWidth
          />
        </View>
      </BottomSheetModal>

      {/* Period Select Modal */}
      <BottomSheetModal
        visible={periodModalVisible}
        title="Select Period"
        onClose={() => setPeriodModalVisible(false)}
        closeAccessibilityLabel="Close period selector"
      >
        {PERIOD_OPTIONS.map((opt) => {
          const active = opt.key === period;
          return (
            <Pressable
              key={opt.key}
              accessibilityRole="button"
              onPress={() => {
                setPeriod(opt.key);
                setPeriodModalVisible(false);
              }}
              className={cn(
                'flex-row items-center justify-between min-h-touch-min py-smd px-smd rounded-md mb-xs active:opacity-75',
                active && 'bg-brand-bg'
              )}
            >
              <Text
                className={cn(
                  'text-card-title text-foreground',
                  active && 'text-brand font-bold'
                )}
              >
                {opt.label}
              </Text>
              {active && <AppIcon name="check" size={IconSizes.md} tone="brand" />}
            </Pressable>
          );
        })}
      </BottomSheetModal>
    </ScreenWrapper>
  );
}
