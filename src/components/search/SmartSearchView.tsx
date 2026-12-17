import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Pressable,
  FlatList,
  Modal,
  RefreshControl,
} from 'react-native';
import { Text } from '@/components/primitives/text';
import {
  Calendar as CalendarIcon,
  ChevronDown,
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
  type SmartSearchEntry,
} from '@/lib/smartSearch';
import { exportHtmlAsPdf, exportRowsAsCsv } from '@/lib/exportUtils';
import { dataSync } from '@/lib/dataSync';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { useTheme } from '@/hooks/use-theme';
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
    return <HardHat size={18} color={color} />;
  }
  if (entryKind === 'material_purchase' || entryKind === 'material_legacy') {
    return <Package size={18} color={color} />;
  }
  return <ReceiptIndianRupee size={18} color={color} />;
}

export interface SmartSearchViewProps {
  showBack?: boolean;
}

export function SmartSearchView({ showBack = false }: SmartSearchViewProps) {
  const theme = useTheme();
  const { userId } = useAuth();
  const { sites } = useSites();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedSiteId, setSelectedSiteId] = useState('all');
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
            parseAppError(err, 'Unable to load search records. Please try again.').message,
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
  const hasMore = searchResult.entries.length > visibleCount;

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
            'Search results ready to share',
            undefined,
            `smart-search-csv:${Date.now()}`,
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
          parseAppError(err, 'Could not export search results.').message,
          undefined,
          `smart-search-export-err:${Date.now()}`,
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

  const searchKeyExtractor = useCallback((item: SmartSearchEntry) => item.id, []);

  const renderSearchItem = useCallback(
    ({ item }: { item: SmartSearchEntry }) => (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View details for ${item.description}`}
        onPress={() => setSelectedEntry(item)}
        className="flex-row items-center gap-smd bg-surface rounded-card p-card border border-border shadow-sm active:opacity-80"
      >
        <View className="w-9.5 h-9.5 rounded-md bg-brand-bg items-center justify-center">
          <EntryIcon entryKind={item.entryKind} color={theme.brand} />
        </View>
        <View className="flex-1 gap-0.5 min-w-0">
          <Text className="text-card-title text-foreground" numberOfLines={1}>
            {item.description}
          </Text>
          <View className="flex-row items-center gap-xs mt-0.5">
            <MapPin size={11} color={theme.brand} />
            <Text className="text-label text-brand font-semibold shrink min-w-0" numberOfLines={1}>
              {item.siteName}
            </Text>
            <Text className="text-caption text-foreground-secondary shrink-0" numberOfLines={1}>
              • {formatShortDate(item.date)}
            </Text>
          </View>
          {item.sellerName ? (
            <View className="flex-row items-center gap-xs mt-0.5">
              <Store size={11} color={theme.textSecondary} />
              <Text className="text-caption text-foreground-secondary shrink" numberOfLines={1}>
                {item.sellerName}
              </Text>
            </View>
          ) : null}
        </View>
        <Money amount={item.amount} className="text-card-title font-bold text-brand" />
      </Pressable>
    ),
    [theme.brand, theme.textSecondary],
  );

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Smart Search"
        subtitle="Expenses, materials & daily labour across sites"
        showBack={showBack}
      />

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

        {/* Compact Search Summary Card */}
        <View className="flex-row items-center justify-between gap-sm bg-brand-bg rounded-md px-smd py-sm border border-border">
          <View className="flex-1 flex-row items-center gap-smd">
            <View className="gap-0.5">
              <Text className="text-label text-foreground-secondary">Total Amount</Text>
              <Text className="text-card-title font-bold text-brand tabular-nums">
                {formatCurrency(searchResult.totalAmount)}
              </Text>
            </View>
            <View className="w-px h-7 bg-border" />
            <View className="gap-0.5">
              <Text className="text-label text-foreground-secondary">Matching Entries</Text>
              <Text className="text-card-title font-bold text-foreground tabular-nums">
                {searchResult.matchingCount}
              </Text>
            </View>
          </View>
          <Button
            title="Export"
            variant="outline"
            onPress={() => setExportModalVisible(true)}
            disabled={loading || searchResult.matchingCount === 0}
            icon={<FileDown size={15} color={theme.brand} />}
            className="min-h-touch-compact px-smd"
          />
        </View>
      </View>

      {loading && !refreshing ? (
        <SearchResultsSkeleton count={5} />
      ) : effectiveSearchError ? (
        <ErrorState
          title="Search failed"
          message={effectiveSearchError}
          onRetry={() => void loadLedgerData(true)}
        />
      ) : (
        <FlatList
          data={visibleEntries}
          keyExtractor={searchKeyExtractor}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={5}
          contentContainerClassName="p-screen-x gap-card-gap pb-xl"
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
        title="Export Search Results"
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
      <Modal
        visible={Boolean(pickingDateFor)}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setPickingDateFor(null)}
      >
        <View className="flex-1 bg-backdrop justify-center p-lg">
          <View className="bg-surface rounded-xl p-md gap-sm">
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
            <Button title="Close" variant="outline" onPress={() => setPickingDateFor(null)} />
          </View>
        </View>
      </Modal>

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
