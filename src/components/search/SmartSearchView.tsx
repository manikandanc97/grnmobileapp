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
import {
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronRight,
  Check,
  FileDown,
  FileSpreadsheet,
  HardHat,
  MapPin,
  Package,
  ReceiptIndianRupee,
  Store,
} from 'lucide-react-native';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SearchBar } from '@/components/ui/SearchBar';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { Button } from '@/components/ui/Button';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Money } from '@/components/ui/Money';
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
  buildSmartSearchCsv,
  buildSmartSearchPdfHtml,
  buildSmartSearchResults,
  groupReportEntriesByDate,
  type ReportListItem,
  type SmartSearchEntry,
} from '@/lib/smartSearch';
import { exportHtmlAsPdf, exportRowsAsCsv } from '@/lib/exportUtils';
import { dataSync } from '@/lib/dataSync';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { useTheme } from '@/hooks/use-theme';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';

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

function EntryIcon({ entryKind, color }: { entryKind: SmartSearchEntry['entryKind']; color: string }) {
  if (entryKind === 'labour_wages') {
    return <HardHat size={IconSizes.sm} color={color} />;
  }
  if (entryKind === 'material_purchase' || entryKind === 'material_legacy') {
    return <Package size={IconSizes.sm} color={color} />;
  }
  return <ReceiptIndianRupee size={IconSizes.sm} color={color} />;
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

  const handleExport = async (format: 'pdf' | 'csv') => {
    if (exportingRef.current || exporting || searchResult.matchingCount === 0) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const meta = {
        searchQuery: debouncedQuery,
        siteLabel: selectedSiteLabel,
        dateRange,
      };
      if (format === 'pdf') {
        const html = buildSmartSearchPdfHtml(searchResult, meta);
        const { filenameBase } = buildSmartSearchCsv(searchResult, meta);
        await exportHtmlAsPdf(html, filenameBase);
      } else {
        const csv = buildSmartSearchCsv(searchResult, meta);
        await exportRowsAsCsv(csv.headers, csv.rows, csv.filenameBase);
        if (mountedRef.current) {
          toast.success(
            'CSV Exported',
            'Report ready to share',
            undefined,
            `reports-csv:${Date.now()}`,
          );
        }
      }
      if (mountedRef.current) {
        setExportModalVisible(false);
      }
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Export Failed',
          parseAppError(err, 'Could not export report.').message,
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
            <EntryIcon entryKind={entry.entryKind} color={theme.brand} />
          </View>

          <View className="flex-1 gap-0.5 min-w-0">
            <Text className="text-card-title text-foreground" numberOfLines={2}>
              {entry.description}
            </Text>

            <View className="flex-row items-start gap-xs">
              <MapPin size={12} color={theme.brand} style={{ marginTop: 2 }} />
              <Text className="text-caption font-semibold text-brand flex-1">
                {entry.siteName}
              </Text>
            </View>

            {hasMeta ? (
              <View className="flex-row flex-wrap items-center gap-x-sm gap-y-0.5">
                {entry.sellerName ? (
                  <View className="flex-row items-center gap-xs shrink min-w-0">
                    <Store size={11} color={theme.textSecondary} />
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
            <ChevronRight size={IconSizes.sm} color={theme.textMuted} />
          </View>
        </Pressable>
      );
    },
    [theme.brand, theme.textMuted, theme.textSecondary, todayDateStr, yesterdayDateStr],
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
              <CalendarIcon size={14} color={theme.brand} />
              <Text className="text-caption font-bold text-foreground">{currentPeriodLabel}</Text>
              <ChevronDown size={15} color={theme.brand} />
            </Pressable>
          </View>

          {period === 'custom' && (
            <View className="flex-row gap-sm">
              <Pressable
                onPress={() => setPickingDateFor('start')}
                className="flex-1 flex-row items-center justify-center gap-1.5 h-touch-compact rounded-sm bg-surface border border-border active:opacity-75"
              >
                <CalendarIcon size={13} color={theme.brand} />
                <Text className="text-caption font-semibold text-foreground">From: {customStart}</Text>
              </Pressable>
              <Pressable
                onPress={() => setPickingDateFor('end')}
                className="flex-1 flex-row items-center justify-center gap-1.5 h-touch-compact rounded-sm bg-surface border border-border active:opacity-75"
              >
                <CalendarIcon size={13} color={theme.brand} />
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
            <Money
              amount={searchResult.totalAmount}
              className="text-financial-large font-bold text-brand"
            />
            <Text className="text-caption text-foreground-secondary" numberOfLines={1}>
              Total · {searchResult.matchingCount}{' '}
              {searchResult.matchingCount === 1 ? 'entry' : 'entries'}
            </Text>
          </View>
          <Button
            title="Export"
            variant="primary"
            onPress={() => setExportModalVisible(true)}
            disabled={loading || searchResult.matchingCount === 0}
            icon={<FileDown size={IconSizes.sm} color={theme.onPrimary} />}
            className="shrink-0"
          />
        </BottomActionBar>
      </KeyboardAvoidingView>

      {/* Read-only Entry Details Popup */}
      <BottomSheetModal
        visible={Boolean(selectedEntry)}
        title="Entry Details"
        onClose={() => setSelectedEntry(null)}
        closeAccessibilityLabel="Close entry details"
      >
        {selectedEntry ? (
          <View className="gap-md pb-sm">
            <View className="bg-brand-bg rounded-md p-md gap-xs">
              <Text className="text-section-title text-foreground">{selectedEntry.description}</Text>
              <Text className="text-financial-large text-brand">
                {formatCurrency(selectedEntry.amount)}
              </Text>
            </View>

            <View className="bg-surface rounded-md border border-border px-md">
              <DetailRow label="Site" value={selectedEntry.siteName} />
              <DetailRow label="Date" value={formatShortDate(selectedEntry.date)} />
              {selectedEntry.sellerName ? (
                <DetailRow label="Seller" value={selectedEntry.sellerName} />
              ) : null}
              {selectedEntry.quantity !== null && Number.isFinite(selectedEntry.quantity) ? (
                <DetailRow
                  label="Quantity"
                  value={
                    selectedEntry.unit
                      ? `${selectedEntry.quantity} ${selectedEntry.unit}`
                      : String(selectedEntry.quantity)
                  }
                />
              ) : selectedEntry.unit ? (
                <DetailRow label="Unit" value={selectedEntry.unit} />
              ) : null}
              {selectedEntry.rate !== null && Number.isFinite(selectedEntry.rate) ? (
                <DetailRow label="Rate" value={formatCurrency(selectedEntry.rate)} />
              ) : null}
              {selectedEntry.notes ? (
                <DetailRow label="Notes" value={selectedEntry.notes} />
              ) : null}
              <DetailRow
                label="Total Amount"
                value={formatCurrency(selectedEntry.amount)}
                highlight
                hideDivider
              />
            </View>
          </View>
        ) : null}
      </BottomSheetModal>

      {/* Export Format Selection Popup */}
      <BottomSheetModal
        visible={exportModalVisible}
        title="Export Report"
        onClose={() => setExportModalVisible(false)}
        closeAccessibilityLabel="Close export options"
      >
        <View className="gap-md pb-sm">
          <Text className="text-secondary text-foreground-secondary">
            {searchResult.matchingCount}{' '}
            {searchResult.matchingCount === 1 ? 'entry' : 'entries'} • Total:{' '}
            {formatCurrency(searchResult.totalAmount)}
          </Text>
          <View className="flex-row gap-sm">
            <Button
              title="Export PDF"
              variant="outline"
              onPress={() => void handleExport('pdf')}
              disabled={exporting}
              icon={<FileDown size={16} color={theme.brand} />}
              className="flex-1"
            />
            <Button
              title="Export CSV"
              onPress={() => void handleExport('csv')}
              disabled={exporting}
              icon={<FileSpreadsheet size={16} color={theme.onPrimary} />}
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
          <Button title="Done" onPress={() => setPickingDateFor(null)} fullWidth />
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
              {active && <Check size={18} color={theme.brand} />}
            </Pressable>
          );
        })}
      </BottomSheetModal>
    </ScreenWrapper>
  );
}

function DetailRow({
  label,
  value,
  highlight = false,
  hideDivider = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  hideDivider?: boolean;
}) {
  return (
    <View
      className={cn(
        'flex-row justify-between items-start gap-md py-2.5 border-b border-border-subtle',
        hideDivider && 'border-b-0'
      )}
    >
      <Text className="text-caption text-foreground-secondary">{label}</Text>
      <Text
        className={cn(
          'text-secondary font-semibold text-foreground flex-1 text-right',
          highlight && 'text-brand font-bold'
        )}
      >
        {value}
      </Text>
    </View>
  );
}
