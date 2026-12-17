import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  ScrollView,
  Pressable,
  RefreshControl,
  Modal,
  TextInput,
  LayoutChangeEvent,
} from 'react-native';
import Animated, {
  useAnimatedScrollHandler,
  useSharedValue,
} from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { safePush } from '@/lib/navigationHistory';
import {
  FileDown,
  FileSpreadsheet,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronRight,
  Check,
  Search,
  X,
} from 'lucide-react-native';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { Button } from '@/components/ui/Button';
import { AppTabs } from '@/components/ui/AppTabs';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { ReportsSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';
import { useAuth } from '@/providers/AuthProvider';
import { useSites } from '@/hooks/useSites';
import { getExpensesWithCache, type ExpenseWithSite } from '@/services/expenses';
import { getMaterialsWithCache } from '@/services/materials';
import {
  fetchReportAllLaborRows,
  fetchReportLabourSalaryData,
  invalidateReportsCache,
} from '@/services/reports';
import type {
  MaterialRow,
  SiteLaborDailyRow,
  SiteSalarySettingRow,
  WeeklyLabourSettlementRow,
} from '@/types/database';
import type { MaterialItem } from '@/types/dashboard';
import { formatCurrency } from '@/lib/finance';
import { formatDate, formatLocalDateStr, parseSafeDate } from '@/lib/dateUtils';
import {
  PeriodFilter,
  computeReportDateRange,
  validateReportDateRange,
} from '@/lib/reportsCalculations';
import {
  buildExpensesReport,
  buildExpensesReportCsv,
  buildExpensesReportPdfHtml,
  buildLabourReport,
  buildLabourReportCsv,
  buildLabourReportPdfHtml,
  buildSiteWiseCsv,
  buildSiteWisePdfHtml,
  buildSiteWiseReport,
  buildSupplierDirectoryCsv,
  buildSupplierDirectoryPdfHtml,
} from '@/lib/reportsV2';
import { exportHtmlAsPdf, exportRowsAsCsv } from '@/lib/exportUtils';
import {
  buildSupplierAccountsReportCsv,
  buildSupplierAccountsReportPdfHtml,
  prepareSupplierAccountsReportData,
  type SupplierAccountsExportFormat,
  type SupplierAccountsExportScope,
} from '@/lib/supplierAccountsReport';
import { useSupplierAccounts } from '@/hooks/useSupplierAccounts';
import { SupplierAccountsTab } from '@/components/reports/SupplierAccountsTab';
import { SupplierAccountsExportSheet } from '@/components/reports/SupplierAccountsExportSheet';
import { dataSync } from '@/lib/dataSync';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import { Spacing } from '@/constants/theme';

type ReportTab = 'site' | 'expenses' | 'labour' | 'suppliers';

const REPORT_TABS: readonly { key: ReportTab; label: string }[] = [
  { key: 'site', label: 'Site-wise' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'labour', label: 'Labour' },
  { key: 'suppliers', label: 'Suppliers' },
];

const PERIOD_OPTIONS: { key: PeriodFilter; label: string }[] = [
  { key: 'all', label: 'All Time' },
  { key: 'daily', label: 'Today' },
  { key: 'weekly', label: 'This Week' },
  { key: 'monthly', label: 'This Month' },
  { key: 'custom', label: 'Custom Date Range' },
];

const PAGE_SIZE = 20;

const SEARCH_PLACEHOLDERS: Record<ReportTab, string> = {
  site: 'Search sites...',
  expenses: 'Search description, supplier, or site...',
  labour: 'Search site or work type...',
  suppliers: 'Search supplier across all sites...',
};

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

export default function ReportsScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ siteId?: string }>();
  const { userId } = useAuth();
  const { sites } = useSites();

  const [userSiteSelection, setUserSiteSelection] = useState<{ routeSiteId?: string; siteId: string } | null>(null);
  const userSiteId = userSiteSelection && userSiteSelection.routeSiteId === params.siteId ? userSiteSelection.siteId : '';
  const setUserSiteId = useCallback(
    (siteId: string) => setUserSiteSelection({ routeSiteId: params.siteId, siteId }),
    [params.siteId],
  );
  const selectedSiteId = userSiteId || params.siteId || 'all';

  const [activeTab, setActiveTab] = useState<ReportTab>('site');
  const [hasVisitedLabourTab, setHasVisitedLabourTab] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSupplierKey, setSelectedSupplierKey] = useState<string | null>(null);
  const [supplierExportSheetVisible, setSupplierExportSheetVisible] = useState(false);

  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [periodModalVisible, setPeriodModalVisible] = useState(false);
  const currentPeriodLabel = PERIOD_OPTIONS.find((p) => p.key === period)?.label || 'All Time';

  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return formatLocalDateStr(d);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => formatLocalDateStr(new Date()));
  const [pickingDateFor, setPickingDateFor] = useState<'start' | 'end' | null>(null);

  const dateRangeValidation = useMemo(() => {
    if (period !== 'custom') return { valid: true };
    return validateReportDateRange(customStart, customEnd);
  }, [period, customStart, customEnd]);

  const dateRange = useMemo(
    () => computeReportDateRange(period, customStart, customEnd),
    [period, customStart, customEnd],
  );

  // Horizontal swipe pager state
  const pagerRef = useRef<Animated.ScrollView | null>(null);
  const [pagerWidth, setPagerWidth] = useState(0);
  const scrollProgress = useSharedValue(0);

  const handlePagerLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const w = e.nativeEvent.layout.width;
      if (w > 0 && w !== pagerWidth) {
        setPagerWidth(w);
        const idx = REPORT_TABS.findIndex((t) => t.key === activeTab);
        if (idx > 0) {
          pagerRef.current?.scrollTo({ x: idx * w, animated: false });
        }
      }
    },
    [pagerWidth, activeTab],
  );

  const handlePagerScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      const width = event.layoutMeasurement.width;
      if (width > 0) {
        scrollProgress.value = event.contentOffset.x / width;
      }
    },
  });

  const handleSelectTab = useCallback(
    (tab: ReportTab) => {
      if (tab === 'labour') setHasVisitedLabourTab(true);
      setActiveTab(tab);
      const idx = REPORT_TABS.findIndex((t) => t.key === tab);
      if (idx >= 0 && pagerWidth > 0) {
        pagerRef.current?.scrollTo({ x: idx * pagerWidth, animated: true });
      }
    },
    [pagerWidth],
  );

  const handlePagerMomentumEnd = useCallback(
    (e: { nativeEvent: { contentOffset: { x: number } } }) => {
      if (pagerWidth <= 0) return;
      const idx = Math.round(e.nativeEvent.contentOffset.x / pagerWidth);
      const targetTab = REPORT_TABS[idx]?.key;
      if (targetTab && targetTab !== activeTab) {
        if (targetTab === 'labour') setHasVisitedLabourTab(true);
        setActiveTab(targetTab);
      }
    },
    [pagerWidth, activeTab],
  );

  // Canonical dataset state (fetched once and cached; filtered in-memory)
  const [expenses, setExpenses] = useState<ExpenseWithSite[]>([]);
  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [laborRows, setLaborRows] = useState<SiteLaborDailyRow[]>([]);
  const [salarySettingsBySite, setSalarySettingsBySite] = useState<Record<string, SiteSalarySettingRow | null>>({});
  const [settlements, setSettlements] = useState<WeeklyLabourSettlementRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Pagination counts (scoped to current filter key so changing filters resets pagination)
  const filterResetKey = `${selectedSiteId}::${dateRange.isAllTime ? 'all' : `${dateRange.start}_${dateRange.end}`}::${searchQuery}`;
  const [sitePageState, setSitePageState] = useState({ key: '', count: PAGE_SIZE });
  const [expensePageState, setExpensePageState] = useState({ key: '', count: PAGE_SIZE });
  const [labourPageState, setLabourPageState] = useState({ key: '', count: PAGE_SIZE });

  const siteVisibleCount = sitePageState.key === filterResetKey ? sitePageState.count : PAGE_SIZE;
  const expenseVisibleCount =
    expensePageState.key === filterResetKey ? expensePageState.count : PAGE_SIZE;
  const labourVisibleCount =
    labourPageState.key === filterResetKey ? labourPageState.count : PAGE_SIZE;

  const sitesKey = useMemo(() => sites.map((s) => s.id).join(','), [sites]);
  const activeSiteIds = useMemo(() => new Set(sitesKey ? sitesKey.split(',') : []), [sitesKey]);
  const activeSiteIdList = useMemo(() => (sitesKey ? sitesKey.split(',') : []), [sitesKey]);
  const requestIdRef = useRef(0);
  const salaryRequestIdRef = useRef(0);
  const hasLoadedRef = useRef(false);

  const loadReportsData = useCallback(
    async (forceRefresh = false) => {
      if (!userId) return;

      const myReqId = ++requestIdRef.current;
      if (!hasLoadedRef.current && !forceRefresh) {
        setLoading(true);
      }
      setError(null);

      try {
        const [expensesRes, materialsRes, laborRes] = await Promise.all([
          getExpensesWithCache(undefined, userId, forceRefresh),
          getMaterialsWithCache(undefined, userId, forceRefresh),
          fetchReportAllLaborRows({ userId, activeSiteIds, forceRefresh }),
        ]);

        if (requestIdRef.current !== myReqId) return;

        const resolvedOwnerId = expensesRes.data[0]?.owner_id ?? userId;
        const activeExpenses = expensesRes.data.filter(
          (e) => !e.deleted_at && (activeSiteIds.size === 0 || activeSiteIds.has(e.site_id)),
        );
        const activeMaterials = materialsRes.data
          .filter((m) => activeSiteIds.size === 0 || activeSiteIds.has(m.siteId))
          .map((m) => toMaterialRow(m, resolvedOwnerId));
        const activeLabor = laborRes.data.filter(
          (l) => activeSiteIds.size === 0 || activeSiteIds.has(l.site_id),
        );

        setExpenses(activeExpenses);
        setMaterials(activeMaterials);
        setLaborRows(activeLabor);
        hasLoadedRef.current = true;
      } catch (err) {
        if (requestIdRef.current === myReqId) {
          setError(parseAppError(err, 'Failed to load report data.').message);
        }
      } finally {
        if (requestIdRef.current === myReqId) {
          setLoading(false);
        }
      }
    },
    [userId, activeSiteIds],
  );

  const loadLabourSalaryData = useCallback(
    async (forceRefresh = false) => {
      if (!userId || (!hasVisitedLabourTab && activeTab !== 'labour')) return;
      const myReqId = ++salaryRequestIdRef.current;
      try {
        const salaryData = await fetchReportLabourSalaryData({
          userId,
          siteIds: activeSiteIdList,
          forceRefresh,
        });
        if (salaryRequestIdRef.current !== myReqId) return;
        setSalarySettingsBySite(salaryData.salarySettingsBySite);
        setSettlements(salaryData.settlements);
      } catch {
        // Non-blocking fallback: labour report still renders daily wage totals
      }
    },
    [userId, activeSiteIdList, hasVisitedLabourTab, activeTab],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadReportsData(false);
  }, [loadReportsData]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadLabourSalaryData(false);
  }, [loadLabourSalaryData]);

  useEffect(() => {
    const handleSync = () => {
      invalidateReportsCache(userId);
      void loadReportsData(true);
      void loadLabourSalaryData(true);
    };
    const unsubMat = dataSync.subscribe('materials', handleSync);
    const unsubExp = dataSync.subscribe('expenses', handleSync);
    const unsubLab = dataSync.subscribe('site_labor', handleSync);
    const unsubBudget = dataSync.subscribe('site_budget', handleSync);
    return () => {
      unsubMat();
      unsubExp();
      unsubLab();
      unsubBudget();
    };
  }, [loadReportsData, loadLabourSalaryData, userId]);

  const supplierAccounts = useSupplierAccounts({
    userId,
    sites,
    selectedSiteId,
    dateRange,
    searchQuery: activeTab === 'suppliers' ? searchQuery : '',
    selectedSupplierKey,
    enabled: activeTab === 'suppliers',
  });

  const onRefresh = async () => {
    if (activeTab === 'suppliers') {
      await supplierAccounts.refresh(true);
      return;
    }
    setRefreshing(true);
    invalidateReportsCache(userId);
    await Promise.all([loadReportsData(true), loadLabourSalaryData(true)]);
    setRefreshing(false);
  };

  // Computed reports (filters applied before pagination)
  const siteReport = useMemo(
    () =>
      buildSiteWiseReport({
        sites,
        selectedSiteId,
        dateRange,
        searchQuery: activeTab === 'site' ? searchQuery : '',
        expenses,
        materials,
        laborRows,
      }),
    [sites, selectedSiteId, dateRange, activeTab, searchQuery, expenses, materials, laborRows],
  );

  const expensesReport = useMemo(
    () =>
      buildExpensesReport({
        sites,
        selectedSiteId,
        dateRange,
        searchQuery: activeTab === 'expenses' ? searchQuery : '',
        expenses,
        materials,
        laborRows,
      }),
    [sites, selectedSiteId, dateRange, activeTab, searchQuery, expenses, materials, laborRows],
  );

  const labourReport = useMemo(
    () =>
      buildLabourReport({
        sites,
        selectedSiteId,
        dateRange,
        searchQuery: activeTab === 'labour' ? searchQuery : '',
        laborRows,
        expenses,
        salarySettingsBySite,
        settlements,
      }),
    [
      sites,
      selectedSiteId,
      dateRange,
      activeTab,
      searchQuery,
      laborRows,
      expenses,
      salarySettingsBySite,
      settlements,
    ],
  );

  const visibleSiteRows = useMemo(
    () => siteReport.rows.slice(0, siteVisibleCount),
    [siteReport.rows, siteVisibleCount],
  );
  const visibleExpenseEntries = useMemo(
    () => expensesReport.entries.slice(0, expenseVisibleCount),
    [expensesReport.entries, expenseVisibleCount],
  );
  const visibleLabourSites = useMemo(
    () => labourReport.sites.slice(0, labourVisibleCount),
    [labourReport.sites, labourVisibleCount],
  );

  const hasSupplierFilters = selectedSiteId !== 'all' || !dateRange.isAllTime;
  const selectedSiteLabel =
    selectedSiteId === 'all'
      ? 'All Sites'
      : sites.find((s) => s.id === selectedSiteId)?.name || 'Selected Site';

  const exportingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleSupplierExport = async (
    scope: SupplierAccountsExportScope,
    format: SupplierAccountsExportFormat,
  ) => {
    if (exportingRef.current || exporting || !supplierAccounts.selectedView) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const view = supplierAccounts.selectedView;
      const sourceEntries = scope === 'full' ? view.fullTransactions : view.transactions;
      const reportData = prepareSupplierAccountsReportData({
        supplierName: view.summary.displayName,
        supplierKey: view.summary.supplierKey,
        scope,
        siteLabel: selectedSiteLabel,
        dateRange,
        entries: sourceEntries,
        ownerId: userId,
        allowedSiteIds: activeSiteIds.size > 0 ? activeSiteIds : undefined,
      });

      if (format === 'pdf') {
        const html = buildSupplierAccountsReportPdfHtml(reportData);
        const filenameBase = buildSupplierAccountsReportCsv(reportData).filenameBase;
        await exportHtmlAsPdf(html, filenameBase);
      } else {
        const csv = buildSupplierAccountsReportCsv(reportData);
        await exportRowsAsCsv(csv.headers, csv.rows, csv.filenameBase);
        if (mountedRef.current) {
          toast.success(
            'CSV Exported',
            'Supplier account report ready to share',
            undefined,
            `supplier-export-csv:${Date.now()}`,
          );
        }
      }
      if (mountedRef.current) {
        setSupplierExportSheetVisible(false);
      }
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Export Failed',
          parseAppError(err, 'Could not export supplier report.').message,
          undefined,
          `supplier-export-err:${Date.now()}`,
        );
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) setExporting(false);
    }
  };

  const handleExportPdf = async () => {
    if (activeTab === 'suppliers' && supplierAccounts.selectedView) {
      if (hasSupplierFilters) {
        setSupplierExportSheetVisible(true);
        return;
      }
      await handleSupplierExport('full', 'pdf');
      return;
    }
    if (exportingRef.current || exporting) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const fileSuffix = dateRange.isAllTime
        ? 'All_Time'
        : `${dateRange.start}_${dateRange.end}`;

      if (activeTab === 'site') {
        const html = buildSiteWisePdfHtml(siteReport, dateRange, selectedSiteLabel);
        await exportHtmlAsPdf(html, `GRN_Site_Report_${fileSuffix}`);
      } else if (activeTab === 'expenses') {
        const html = buildExpensesReportPdfHtml(expensesReport, dateRange, selectedSiteLabel);
        await exportHtmlAsPdf(html, `GRN_Expenses_Report_${fileSuffix}`);
      } else if (activeTab === 'labour') {
        const html = buildLabourReportPdfHtml(labourReport, dateRange, selectedSiteLabel);
        await exportHtmlAsPdf(html, `GRN_Labour_Report_${fileSuffix}`);
      } else {
        const html = buildSupplierDirectoryPdfHtml(
          supplierAccounts.directory,
          dateRange,
          selectedSiteLabel,
        );
        await exportHtmlAsPdf(html, `GRN_Suppliers_Report_${fileSuffix}`);
      }
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Export Failed',
          parseAppError(err, 'Could not export PDF.').message,
          undefined,
          `reports-export-pdf-err:${Date.now()}`,
        );
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    if (activeTab === 'suppliers' && supplierAccounts.selectedView) {
      if (hasSupplierFilters) {
        setSupplierExportSheetVisible(true);
        return;
      }
      await handleSupplierExport('full', 'csv');
      return;
    }
    if (exportingRef.current || exporting) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const fileSuffix = dateRange.isAllTime
        ? 'All_Time'
        : `${dateRange.start}_${dateRange.end}`;

      if (activeTab === 'site') {
        const csv = buildSiteWiseCsv(siteReport);
        await exportRowsAsCsv(csv.headers, csv.rows, `GRN_Site_Report_${fileSuffix}`);
      } else if (activeTab === 'expenses') {
        const csv = buildExpensesReportCsv(expensesReport);
        await exportRowsAsCsv(csv.headers, csv.rows, `GRN_Expenses_Report_${fileSuffix}`);
      } else if (activeTab === 'labour') {
        const csv = buildLabourReportCsv(labourReport);
        await exportRowsAsCsv(csv.headers, csv.rows, `GRN_Labour_Report_${fileSuffix}`);
      } else {
        const csv = buildSupplierDirectoryCsv(supplierAccounts.directory);
        await exportRowsAsCsv(csv.headers, csv.rows, `GRN_Suppliers_Report_${fileSuffix}`);
      }

      if (mountedRef.current) {
        toast.success(
          'CSV Exported',
          'Report ready to share',
          undefined,
          `reports-export-csv:${Date.now()}`,
        );
      }
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Export Failed',
          parseAppError(err, 'Could not export CSV.').message,
          undefined,
          `reports-export-csv-err:${Date.now()}`,
        );
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) setExporting(false);
    }
  };

  const isCurrentTabLoading =
    activeTab === 'suppliers'
      ? supplierAccounts.loading && !supplierAccounts.refreshing
      : loading && !refreshing;
  const dateRangeError =
    period === 'custom' && !dateRangeValidation.valid
      ? dateRangeValidation.error || 'Start date cannot be after end date.'
      : null;
  const currentTabError =
    activeTab === 'suppliers' ? supplierAccounts.error : dateRangeError || error;

  const utilizationColor =
    siteReport.summary.utilizationPercent >= 100
      ? theme.error
      : siteReport.summary.utilizationPercent >= 80
        ? theme.warning
        : theme.brand;

  const utilizationTextClass =
    siteReport.summary.utilizationPercent >= 100
      ? 'text-error'
      : siteReport.summary.utilizationPercent >= 80
        ? 'text-warning'
        : 'text-brand';

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Reports & Analytics"
        subtitle={dateRange.isAllTime ? 'All Time' : `${dateRange.start} to ${dateRange.end}`}
        showBack={Boolean(params.siteId)}
        showSearch
      />

      <View className="px-screen-x pt-sm pb-sm gap-sm bg-background border-b border-border">
        <View className="flex-row items-center gap-sm">
          <View className="flex-1">
            <SiteSelectorBar
              sites={sites}
              selectedSiteId={selectedSiteId}
              onSelectSite={setUserSiteId}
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

        <View className="flex-row items-center gap-sm h-10 px-2.5 rounded-md bg-surface border border-border">
          <Search size={15} color={theme.textMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={SEARCH_PLACEHOLDERS[activeTab]}
            placeholderTextColor={theme.textMuted}
            className="flex-1 text-secondary text-foreground py-0"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel={SEARCH_PLACEHOLDERS[activeTab]}
          />
          {searchQuery.length > 0 && (
            <Pressable
              onPress={() => setSearchQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear report search"
              hitSlop={8}
            >
              <X size={15} color={theme.textMuted} />
            </Pressable>
          )}
        </View>

        <AppTabs
          tabs={REPORT_TABS}
          activeKey={activeTab}
          onSelect={handleSelectTab}
          variant="equal"
          scrollProgress={scrollProgress}
          style={{ marginHorizontal: -Spacing.md, marginBottom: -Spacing.sm }}
        />
      </View>

      {isCurrentTabLoading ? (
        <View className="flex-1">
          <ReportsSkeleton tab={activeTab} />
        </View>
      ) : currentTabError ? (
        <ErrorState
          title="Unable to load reports"
          message={currentTabError}
          onRetry={() =>
            activeTab === 'suppliers'
              ? void supplierAccounts.refresh(true)
              : void loadReportsData(true)
          }
        />
      ) : (
        <View className="flex-1" onLayout={handlePagerLayout}>
          <Animated.ScrollView
            ref={pagerRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={handlePagerScroll}
            scrollEventThrottle={16}
            onMomentumScrollEnd={handlePagerMomentumEnd}
            keyboardShouldPersistTaps="handled"
          >
            {/* 1. Site-wise Report */}
            <View style={{ width: pagerWidth || '100%' }}>
              <ScrollView
                className="flex-1 bg-background"
                contentContainerClassName="p-md gap-md pb-lg"
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={onRefresh}
                    tintColor={theme.primary}
                    colors={[theme.primary]}
                  />
                }
              >
                <Card className="gap-2.5 shadow-none">
                  <View className="flex-row items-center justify-between gap-sm">
                    <Text className="text-card-title text-brand shrink">Financial Summary</Text>
                    <View className="bg-brand-bg px-sm py-0.5 rounded-full">
                      <Text className="text-label text-brand">Lifetime</Text>
                    </View>
                  </View>

                  <View className="flex-row justify-between gap-sm">
                    <View className="flex-1 gap-0.5">
                      <Text className="text-label text-foreground-secondary">Project Budget</Text>
                      <Text className="text-secondary font-bold text-foreground tabular-nums">
                        {formatCurrency(siteReport.summary.totalBudget)}
                      </Text>
                    </View>
                    <View className="flex-1 gap-0.5">
                      <Text className="text-label text-foreground-secondary">Total Expense</Text>
                      <Text className="text-secondary font-bold text-foreground tabular-nums">
                        {formatCurrency(siteReport.summary.totalExpense)}
                      </Text>
                    </View>
                    <View className="flex-1 gap-0.5">
                      <Text className="text-label text-foreground-secondary">Remaining Budget</Text>
                      <Text
                        className={cn(
                          'text-secondary font-bold text-foreground tabular-nums',
                          siteReport.summary.remainingBudget < 0 && 'text-error'
                        )}
                      >
                        {formatCurrency(siteReport.summary.remainingBudget)}
                      </Text>
                    </View>
                  </View>

                  <View className="gap-xs">
                    <View className="flex-row justify-between items-center">
                      <Text className="text-caption text-foreground-secondary">Budget Utilization</Text>
                      <Text className={cn('text-caption font-bold tabular-nums', utilizationTextClass)}>
                        {siteReport.summary.utilizationPercent}%
                      </Text>
                    </View>
                    <View className="h-2 rounded-full bg-surface-muted overflow-hidden">
                      <View
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(0, siteReport.summary.utilizationPercent))}%`,
                          backgroundColor: utilizationColor,
                        }}
                      />
                    </View>
                  </View>

                  {siteReport.isPeriodFiltered && (
                    <View className="flex-row justify-between items-center bg-surface-muted px-2.5 py-1.5 rounded-sm">
                      <Text className="text-caption text-foreground-secondary">
                        Period Expense ({currentPeriodLabel})
                      </Text>
                      <Text className="text-caption font-bold text-brand tabular-nums">
                        {formatCurrency(siteReport.summary.periodExpense)}
                      </Text>
                    </View>
                  )}
                </Card>

                <Card className="gap-2.5 shadow-none">
                  <View className="flex-row items-center justify-between gap-sm">
                    <Text className="text-card-title text-brand shrink">Sites</Text>
                    <View className="px-sm py-0.5 rounded-full bg-surface-muted border border-border-subtle">
                      <Text className="text-label text-foreground-secondary">
                        {siteReport.matchingSiteCount}{' '}
                        {siteReport.matchingSiteCount === 1 ? 'site' : 'sites'}
                      </Text>
                    </View>
                  </View>

                  {visibleSiteRows.map((s, idx) => {
                    const rowColorClass =
                      s.utilizationPercent >= 100
                        ? 'text-error'
                        : s.utilizationPercent >= 80
                          ? 'text-warning'
                          : 'text-brand';

                    return (
                      <Pressable
                        key={s.siteId}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${s.siteName} details`}
                        onPress={() => safePush(router, `/(app)/sites/${s.siteId}`)}
                        className={cn(
                          'py-2.5 border-b border-border-subtle gap-1.5 active:opacity-75',
                          idx === visibleSiteRows.length - 1 && 'border-b-0 pb-0.5'
                        )}
                      >
                        <View className="flex-row items-center justify-between gap-sm">
                          <Text className="text-secondary font-bold text-foreground flex-1" numberOfLines={1}>
                            {s.siteName}
                          </Text>
                          <View className="flex-row items-center gap-xs">
                            <Text className={cn('text-caption font-bold tabular-nums', rowColorClass)}>
                              {s.utilizationPercent}%
                            </Text>
                            <ChevronRight size={15} color={theme.textMuted} />
                          </View>
                        </View>

                        <View className="flex-row justify-between gap-sm">
                          <View className="flex-1 gap-0.5">
                            <Text className="text-label text-foreground-secondary">Budget</Text>
                            <Text className="text-caption font-bold text-foreground tabular-nums">
                              {formatCurrency(s.budget)}
                            </Text>
                          </View>
                          <View className="flex-1 gap-0.5">
                            <Text className="text-label text-foreground-secondary">Total Expense</Text>
                            <Text className="text-caption font-bold text-foreground tabular-nums">
                              {formatCurrency(s.totalExpense)}
                            </Text>
                          </View>
                          <View className="flex-1 gap-0.5 items-end">
                            <Text className="text-label text-foreground-secondary">Remaining</Text>
                            <Text
                              className={cn(
                                'text-caption font-bold text-foreground tabular-nums',
                                s.remainingBudget < 0 && 'text-error'
                              )}
                            >
                              {formatCurrency(s.remainingBudget)}
                            </Text>
                          </View>
                        </View>

                        {siteReport.isPeriodFiltered && (
                          <Text className="text-label text-brand tabular-nums">
                            Period Expense: {formatCurrency(s.periodExpense)}
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}

                  {siteReport.rows.length > siteVisibleCount && (
                    <View className="mt-xs items-center">
                      <Button
                        title={`Show More (${siteReport.rows.length - siteVisibleCount} remaining)`}
                        variant="outline"
                        onPress={() =>
                          setSitePageState({
                            key: filterResetKey,
                            count: siteVisibleCount + PAGE_SIZE,
                          })
                        }
                      />
                    </View>
                  )}

                  {siteReport.rows.length === 0 && (
                    <Text className="text-secondary text-foreground-secondary text-center py-smd">
                      No matching sites found.
                    </Text>
                  )}
                </Card>
              </ScrollView>
            </View>

            {/* 2. Expenses Report */}
            <View style={{ width: pagerWidth || '100%' }}>
              <ScrollView
                className="flex-1 bg-background"
                contentContainerClassName="p-md gap-md pb-lg"
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={onRefresh}
                    tintColor={theme.primary}
                    colors={[theme.primary]}
                  />
                }
              >
                <Card className="gap-2.5 shadow-none">
                  <View className="flex-row items-center justify-between gap-sm">
                    <Text className="text-card-title text-brand shrink">Filtered Expenses</Text>
                    <View className="px-sm py-0.5 rounded-full bg-surface-muted border border-border-subtle">
                      <Text className="text-label text-foreground-secondary">
                        {expensesReport.matchingCount}{' '}
                        {expensesReport.matchingCount === 1 ? 'entry' : 'entries'}
                      </Text>
                    </View>
                  </View>
                  <Text className="text-page-title text-foreground tabular-nums">
                    {formatCurrency(expensesReport.totalAmount)}
                  </Text>
                  <Text className="text-caption text-foreground-secondary">
                    Includes construction expenses, material purchases & daily labour wages
                  </Text>
                </Card>

                <Card className="gap-2.5 shadow-none">
                  <View className="flex-row items-center justify-between gap-sm">
                    <Text className="text-card-title text-brand shrink">Expense Entries</Text>
                    <Text className="text-caption text-foreground-secondary">
                      Showing {visibleExpenseEntries.length} of {expensesReport.matchingCount}
                    </Text>
                  </View>

                  {visibleExpenseEntries.map((entry, idx) => (
                    <View
                      key={entry.id}
                      className={cn(
                        'flex-row items-center justify-between py-2.5 border-b border-border-subtle gap-sm',
                        idx === visibleExpenseEntries.length - 1 && 'border-b-0 pb-0.5'
                      )}
                    >
                      <View className="flex-1 min-w-0">
                        <Text className="text-secondary font-bold text-foreground" numberOfLines={1}>
                          {entry.description}
                        </Text>
                        <Text className="text-label text-foreground-secondary mt-0.5" numberOfLines={1}>
                          {formatShortDate(entry.date)} • {entry.siteName}
                          {entry.typeLabel !== 'Expense' ? ` • ${entry.typeLabel}` : ''}
                        </Text>
                        {(entry.quantityRateText || entry.supplierName) && (
                          <Text className="text-label text-brand mt-0.5" numberOfLines={1}>
                            {[
                              entry.quantityRateText,
                              entry.supplierName ? `Supplier: ${entry.supplierName}` : null,
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </Text>
                        )}
                      </View>
                      <Text className="text-secondary font-bold text-brand tabular-nums">
                        {formatCurrency(entry.amount)}
                      </Text>
                    </View>
                  ))}

                  {expensesReport.entries.length > expenseVisibleCount && (
                    <View className="mt-xs items-center">
                      <Button
                        title={`Show More (${expensesReport.entries.length - expenseVisibleCount} remaining)`}
                        variant="outline"
                        onPress={() =>
                          setExpensePageState({
                            key: filterResetKey,
                            count: expenseVisibleCount + PAGE_SIZE,
                          })
                        }
                      />
                    </View>
                  )}

                  {expensesReport.entries.length === 0 && (
                    <Text className="text-secondary text-foreground-secondary text-center py-smd">
                      No expenses match the selected filters.
                    </Text>
                  )}
                </Card>
              </ScrollView>
            </View>

            {/* 3. Labour Report */}
            <View style={{ width: pagerWidth || '100%' }}>
              <ScrollView
                className="flex-1 bg-background"
                contentContainerClassName="p-md gap-md pb-lg"
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={onRefresh}
                    tintColor={theme.primary}
                    colors={[theme.primary]}
                  />
                }
              >
                <Card className="gap-2.5 shadow-none">
                  <View className="flex-row items-center justify-between gap-sm">
                    <Text className="text-card-title text-brand shrink">Labour Summary</Text>
                    <View className="px-sm py-0.5 rounded-full bg-surface-muted border border-border-subtle">
                      <Text className="text-label text-foreground-secondary">Read-only</Text>
                    </View>
                  </View>

                  <View className="flex-row justify-between gap-sm">
                    <View className="flex-1 gap-0.5">
                      <Text className="text-label text-foreground-secondary">Total Wages</Text>
                      <Text className="text-secondary font-bold text-foreground tabular-nums">
                        {formatCurrency(labourReport.totals.totalWages)}
                      </Text>
                    </View>
                    <View className="flex-1 gap-0.5">
                      <Text className="text-label text-foreground-secondary">Worker-Days</Text>
                      <Text className="text-secondary font-bold text-foreground tabular-nums">
                        {labourReport.totals.totalWorkerDays}
                      </Text>
                    </View>
                    <View className="flex-1 gap-0.5">
                      <Text className="text-label text-foreground-secondary">Net Balance</Text>
                      <Text className="text-secondary font-bold text-foreground tabular-nums">
                        {formatCurrency(labourReport.totals.netBalance)}
                      </Text>
                    </View>
                  </View>

                  <View className="flex-row justify-between flex-wrap gap-sm">
                    <Text className="text-caption text-foreground-secondary tabular-nums">
                      Advances Paid: {formatCurrency(labourReport.totals.advancesPaid)}
                    </Text>
                    <Text className="text-caption text-foreground-secondary tabular-nums">
                      Settlements Paid: {formatCurrency(labourReport.totals.settlementsPaid)}
                    </Text>
                  </View>
                </Card>

                {visibleLabourSites.map((site) => (
                  <Card key={site.siteId} className="gap-2.5 shadow-none">
                    <View className="flex-row items-center justify-between gap-sm">
                      <Text className="text-card-title text-brand shrink" numberOfLines={1}>
                        {site.siteName}
                      </Text>
                      <Text className="text-secondary font-bold text-brand tabular-nums">
                        {formatCurrency(site.totalWages)}
                      </Text>
                    </View>

                    <Text className="text-label text-foreground-secondary">
                      {site.workerDays} worker-days • {site.totalShifts} shifts • Advances:{' '}
                      {formatCurrency(site.advancesPaid)} • Settled:{' '}
                      {formatCurrency(site.settlementsPaid)}
                    </Text>

                    {site.workBreakdown.length > 0 && (
                      <View className="flex-row flex-wrap gap-1.5">
                        {site.workBreakdown.map((w) => (
                          <View key={w.key} className="px-sm py-xs rounded-sm bg-surface-muted">
                            <Text className="text-label text-foreground">
                              {w.label}: {formatCurrency(w.amount)}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}

                    <View className="bg-surface-muted rounded-md p-2.5 gap-1.5">
                      <View className="flex-row items-center justify-between gap-sm">
                        <Text className="text-caption font-bold text-foreground">
                          Weekly Salary ({site.weeklySummary.weekLabel})
                        </Text>
                        <Text className="text-label text-foreground-secondary">
                          {site.weeklySummary.cycleLabel}
                        </Text>
                      </View>
                      <View className="flex-row justify-between gap-sm">
                        <View className="flex-1 gap-0.5">
                          <Text className="text-label text-foreground-secondary">Gross Wages</Text>
                          <Text className="text-caption font-bold text-foreground tabular-nums">
                            {formatCurrency(site.weeklySummary.grossWages)}
                          </Text>
                        </View>
                        <View className="flex-1 gap-0.5">
                          <Text className="text-label text-foreground-secondary">Advance Deducted</Text>
                          <Text className="text-caption font-bold text-foreground tabular-nums">
                            {formatCurrency(site.weeklySummary.advancesDeducted)}
                          </Text>
                        </View>
                        <View className="flex-1 gap-0.5 items-end">
                          <Text className="text-label text-foreground-secondary">Net Salary</Text>
                          <Text className="text-caption font-bold text-brand tabular-nums">
                            {formatCurrency(site.weeklySummary.netSalary)}
                          </Text>
                        </View>
                      </View>
                    </View>

                    {site.settlements.length > 0 && (
                      <View className="gap-1 pt-0.5">
                        <Text className="text-caption font-bold text-foreground-secondary">
                          Recent Settlements
                        </Text>
                        {site.settlements.slice(0, 3).map((st) => (
                          <Text
                            key={st.id}
                            className="text-label text-foreground-secondary"
                            numberOfLines={1}
                          >
                            {formatShortDate(st.settlementDate)} • {st.workGroup} • Net:{' '}
                            {formatCurrency(st.netPaid)} (Adv: {formatCurrency(st.advancesDeducted)})
                          </Text>
                        ))}
                      </View>
                    )}
                  </Card>
                ))}

                {labourReport.sites.length > labourVisibleCount && (
                  <View className="mt-xs items-center">
                    <Button
                      title={`Show More (${labourReport.sites.length - labourVisibleCount} remaining)`}
                      variant="outline"
                      onPress={() =>
                        setLabourPageState({
                          key: filterResetKey,
                          count: labourVisibleCount + PAGE_SIZE,
                        })
                      }
                    />
                  </View>
                )}

                {labourReport.sites.length === 0 && (
                  <Card className="shadow-none">
                    <Text className="text-secondary text-foreground-secondary text-center py-smd">
                      No labour records match the selected filters.
                    </Text>
                  </Card>
                )}
              </ScrollView>
            </View>

            {/* 4. Suppliers Report */}
            <View style={{ width: pagerWidth || '100%' }}>
              <ScrollView
                className="flex-1 bg-background"
                contentContainerClassName="p-md gap-md pb-lg"
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl
                    refreshing={supplierAccounts.refreshing}
                    onRefresh={onRefresh}
                    tintColor={theme.primary}
                    colors={[theme.primary]}
                  />
                }
              >
                <SupplierAccountsTab
                  directory={supplierAccounts.directory}
                  searchQuery={searchQuery}
                  onChangeSearchQuery={setSearchQuery}
                  selectedSupplierKey={selectedSupplierKey}
                  onSelectSupplier={setSelectedSupplierKey}
                  selectedView={supplierAccounts.selectedView}
                  selectedSiteId={selectedSiteId}
                  onSelectSite={setUserSiteId}
                  isCached={supplierAccounts.isCached}
                  hideSearch
                />
              </ScrollView>
            </View>
          </Animated.ScrollView>
        </View>
      )}

      {!currentTabError && (
        <BottomActionBar>
          <Button
            title="Export PDF"
            variant="outline"
            onPress={handleExportPdf}
            disabled={exporting || isCurrentTabLoading}
            icon={<FileDown size={16} color={theme.brand} />}
            className="flex-1"
          />
          <Button
            title="Export CSV"
            onPress={handleExportCsv}
            disabled={exporting || isCurrentTabLoading}
            icon={<FileSpreadsheet size={16} color={theme.onPrimary} />}
            className="flex-1"
          />
        </BottomActionBar>
      )}

      <SupplierAccountsExportSheet
        visible={supplierExportSheetVisible}
        supplierName={supplierAccounts.selectedView?.summary.displayName ?? ''}
        hasActiveFilters={hasSupplierFilters}
        allCount={supplierAccounts.selectedView?.fullTransactions.length ?? 0}
        filteredCount={supplierAccounts.selectedView?.transactions.length ?? 0}
        exporting={exporting}
        onClose={() => setSupplierExportSheetVisible(false)}
        onExport={(scope, format) => void handleSupplierExport(scope, format)}
      />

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
