import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  RefreshControl,
  Modal,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  FileDown,
  FileSpreadsheet,
  Calendar as CalendarIcon,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Check,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { DonutChart } from '@/components/ui/DonutChart';
import { Button } from '@/components/ui/Button';
import { AppTabs } from '@/components/ui/AppTabs';
import { ReportsSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';
import { useAuth } from '@/providers/AuthProvider';
import { useSites } from '@/hooks/useSites';
import { supabase } from '@/lib/supabase';
import { calculateRecordLaborCount } from '@/lib/laborShifts';
import { computeSiteStockSummary } from '@/services/materials';
import { ExpenseWithSite } from '@/services/expenses';
import {
  fetchSiteSummaryViaRpc,
  fetchReportMaterials,
  fetchReportMovements,
  fetchReportExpenses,
  invalidateReportsCache,
  SiteCostSummaryRow,
} from '@/services/reports';
import { SiteLaborDailyRow, MaterialMovementRow } from '@/types/database';
import { MaterialItem } from '@/types/dashboard';
import { formatCurrency, fromPaise, toPaise } from '@/lib/finance';
import { formatLocalDateStr } from '@/lib/dateUtils';
import {
  PeriodFilter,
  computeReportDateRange,
  validateReportDateRange,
  isMaterialInReportRange,
  isDateStrInRange,
  aggregateSiteCostSummary,
  aggregateLabourByTrade,
  aggregateExpensesByCategory,
  buildCostReportPdfHtml,
} from '@/lib/reportsCalculations';
import { exportHtmlAsPdf, exportRowsAsCsv } from '@/lib/exportUtils';
import { dataSync } from '@/lib/dataSync';
import { parseAppError } from '@/lib/errorHandler';
import { fetchAllSupabasePages, getWithShortTtl } from '@/lib/requestCache';
import { toast } from '@/lib/toast';
import { Colors, Spacing, Typography, Radius, TouchTargets } from '@/constants/theme';

type ReportTab = 'site' | 'material' | 'labour' | 'expense';

const PERIOD_OPTIONS: { key: PeriodFilter; label: string }[] = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'all', label: 'All Time' },
  { key: 'custom', label: 'Custom' },
];

const LABOR_REPORT_COLUMNS =
  'id, site_id, work_date, mason_count, mason_rate, men_helper_count, men_helper_rate, women_helper_count, women_helper_rate, painter_count, painter_rate, carpenter_count, carpenter_rate, plumber_count, plumber_rate, electrician_count, electrician_rate, bar_bender_count, bar_bender_rate, welder_count, welder_rate, flooring_count, flooring_rate, shift_counts, lump_sum_entries';

const PAGE_SIZE = 20;

export default function ReportsScreen() {
  const params = useLocalSearchParams<{ siteId?: string }>();
  const { userId } = useAuth();
  const { sites } = useSites();

  const [userSiteId, setUserSiteId] = useState<string>('');
  const selectedSiteId = userSiteId || params.siteId || 'all';

  const [activeTab, setActiveTab] = useState<ReportTab>('site');
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [periodModalVisible, setPeriodModalVisible] = useState(false);
  const insets = useSafeAreaInsets();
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

  const filterKey = useMemo(
    () => `${selectedSiteId}::${dateRange.isAllTime ? 'all' : `${dateRange.start}_${dateRange.end}`}`,
    [selectedSiteId, dateRange],
  );

  const [siteSummaryRpc, setSiteSummaryRpc] = useState<SiteCostSummaryRow[] | null>(null);
  const [laborRows, setLaborRows] = useState<SiteLaborDailyRow[]>([]);
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [movements, setMovements] = useState<MaterialMovementRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseWithSite[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const [siteVisibleCount, setSiteVisibleCount] = useState(PAGE_SIZE);
  const [materialVisibleCount, setMaterialVisibleCount] = useState(PAGE_SIZE);

  const [loadedTabs, setLoadedTabs] = useState<Set<ReportTab>>(() => new Set());
  const loadedTabsRef = useRef<{ filterKey: string; tabs: Set<ReportTab> }>({
    filterKey: '',
    tabs: new Set(),
  });
  const requestIdRef = useRef(0);

  const activeSiteIds = useMemo(() => new Set(sites.map((s) => s.id)), [sites]);

  const fetchLaborForRange = useCallback(
    async (forceRefresh = false): Promise<SiteLaborDailyRow[]> => {
      const siteFilter = selectedSiteId === 'all' ? undefined : selectedSiteId;
      const startKey = dateRange.isAllTime ? 'all' : dateRange.start;
      const endKey = dateRange.isAllTime ? 'all' : dateRange.end;
      const cacheKey = `report_labor_${siteFilter || 'all'}_${startKey}_${endKey}`;

      const rows = await getWithShortTtl(
        userId || '',
        cacheKey,
        20_000,
        () =>
          fetchAllSupabasePages<SiteLaborDailyRow>(() => {
            let laborQ = supabase
              .from('site_labor_daily')
              .select(LABOR_REPORT_COLUMNS)
              .order('work_date', { ascending: false })
              .order('id', { ascending: false });
            if (!dateRange.isAllTime) {
              laborQ = laborQ.gte('work_date', dateRange.start).lte('work_date', dateRange.end);
            }
            if (siteFilter) laborQ = laborQ.eq('site_id', siteFilter);
            return laborQ;
          }),
        forceRefresh,
      );

      if (activeSiteIds.size === 0) return rows || [];
      return (rows || []).filter((l) => activeSiteIds.has(l.site_id));
    },
    [selectedSiteId, dateRange, userId, activeSiteIds],
  );

  const fetchTabData = useCallback(
    async (tab: ReportTab, forceRefresh = false) => {
      if (period === 'custom' && !dateRangeValidation.valid) {
        setError(dateRangeValidation.error || 'Start date cannot be after end date.');
        setLoading(false);
        return;
      }

      if (loadedTabsRef.current.filterKey !== filterKey) {
        loadedTabsRef.current = { filterKey, tabs: new Set() };
        setLoadedTabs(new Set());
        setSiteSummaryRpc(null);
        setLaborRows([]);
        setMaterials([]);
        setMovements([]);
        setExpenses([]);
        setSiteVisibleCount(PAGE_SIZE);
        setMaterialVisibleCount(PAGE_SIZE);
      }

      if (!forceRefresh && loadedTabsRef.current.tabs.has(tab)) {
        setLoading(false);
        setError(null);
        return;
      }

      const myRequestId = ++requestIdRef.current;
      if (!forceRefresh) {
        setLoading(true);
      }
      setError(null);

      try {
        const siteFilter = selectedSiteId === 'all' ? undefined : selectedSiteId;

        if (tab === 'site') {
          const rpcSummary = await fetchSiteSummaryViaRpc({
            userId,
            selectedSiteId,
            dateRange,
            forceRefresh,
          });
          if (requestIdRef.current !== myRequestId) return;

          if (rpcSummary !== null) {
            setSiteSummaryRpc(rpcSummary);
          } else {
            // Fallback when offline without RPC cache or RPC unavailable
            const [laborData, mats, exps] = await Promise.all([
              fetchLaborForRange(forceRefresh),
              fetchReportMaterials({ userId, siteId: siteFilter, dateRange, forceRefresh }),
              fetchReportExpenses({ userId, siteId: siteFilter, dateRange, forceRefresh }),
            ]);
            if (requestIdRef.current !== myRequestId) return;
            setSiteSummaryRpc(null);
            setLaborRows(laborData);
            setMaterials(
              mats.filter(
                (m) =>
                  (activeSiteIds.size === 0 || activeSiteIds.has(m.siteId)) &&
                  isMaterialInReportRange(m, dateRange),
              ),
            );
            setExpenses(
              exps.filter(
                (e) =>
                  (activeSiteIds.size === 0 || activeSiteIds.has(e.site_id)) &&
                  isDateStrInRange(e.expense_date, dateRange),
              ),
            );
          }
        } else if (tab === 'material') {
          const [mats, mvs] = await Promise.all([
            fetchReportMaterials({ userId, siteId: siteFilter, dateRange, forceRefresh }),
            fetchReportMovements({ userId, siteId: siteFilter, dateRange, forceRefresh }),
          ]);
          if (requestIdRef.current !== myRequestId) return;
          setMaterials(
            mats.filter(
              (m) =>
                (activeSiteIds.size === 0 || activeSiteIds.has(m.siteId)) &&
                isMaterialInReportRange(m, dateRange),
            ),
          );
          setMovements(
            mvs.filter(
              (mv) =>
                (activeSiteIds.size === 0 || activeSiteIds.has(mv.site_id)) &&
                isDateStrInRange(mv.movement_date, dateRange),
            ),
          );
        } else if (tab === 'labour') {
          const laborData = await fetchLaborForRange(forceRefresh);
          if (requestIdRef.current !== myRequestId) return;
          setLaborRows(laborData);
        } else if (tab === 'expense') {
          const exps = await fetchReportExpenses({
            userId,
            siteId: siteFilter,
            dateRange,
            forceRefresh,
          });
          if (requestIdRef.current !== myRequestId) return;
          setExpenses(
            exps.filter(
              (e) =>
                (activeSiteIds.size === 0 || activeSiteIds.has(e.site_id)) &&
                isDateStrInRange(e.expense_date, dateRange),
            ),
          );
        }

        loadedTabsRef.current.tabs.add(tab);
        setLoadedTabs(new Set(loadedTabsRef.current.tabs));
      } catch (err) {
        if (requestIdRef.current === myRequestId) {
          setError(parseAppError(err, 'Failed to load report data.').message);
        }
      } finally {
        if (requestIdRef.current === myRequestId) {
          setLoading(false);
        }
      }
    },
    [
      period,
      dateRangeValidation,
      filterKey,
      selectedSiteId,
      userId,
      dateRange,
      fetchLaborForRange,
      activeSiteIds,
    ],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchTabData(activeTab);
  }, [fetchTabData, activeTab]);

  useEffect(() => {
    const handleSync = () => {
      invalidateReportsCache(userId);
      loadedTabsRef.current.tabs.clear();
      setLoadedTabs(new Set());
      void fetchTabData(activeTab, true);
    };
    const unsubMat = dataSync.subscribe('materials', handleSync);
    const unsubExp = dataSync.subscribe('expenses', handleSync);
    const unsubLab = dataSync.subscribe('site_labor', handleSync);
    return () => {
      unsubMat();
      unsubExp();
      unsubLab();
    };
  }, [fetchTabData, activeTab, userId]);

  const onRefresh = async () => {
    setRefreshing(true);
    invalidateReportsCache(userId);
    loadedTabsRef.current.tabs.clear();
    setLoadedTabs(new Set());
    await fetchTabData(activeTab, true);
    setRefreshing(false);
  };

  const siteSummary = useMemo(() => {
    if (siteSummaryRpc !== null) {
      return siteSummaryRpc;
    }
    return aggregateSiteCostSummary({ sites, selectedSiteId, laborRows, materials, expenses });
  }, [siteSummaryRpc, sites, selectedSiteId, laborRows, materials, expenses]);

  const totals = useMemo(() => {
    let laborPaise = 0;
    let materialPaise = 0;
    let expensePaise = 0;
    for (const s of siteSummary) {
      laborPaise += toPaise(s.labor);
      materialPaise += toPaise(s.material);
      expensePaise += toPaise(s.expense);
    }
    const labor = fromPaise(laborPaise);
    const material = fromPaise(materialPaise);
    const expense = fromPaise(expensePaise);
    return { labor, material, expense, total: fromPaise(laborPaise + materialPaise + expensePaise) };
  }, [siteSummary]);

  const materialTotal = useMemo(() => {
    if (siteSummaryRpc !== null && !loadedTabs.has('material')) {
      return totals.material;
    }
    return fromPaise(materials.reduce((sum, m) => sum + toPaise(m.totalCost), 0));
  }, [siteSummaryRpc, loadedTabs, totals.material, materials]);

  const expenseTotal = useMemo(() => {
    if (siteSummaryRpc !== null && !loadedTabs.has('expense')) {
      return totals.expense;
    }
    return fromPaise(expenses.reduce((sum, e) => sum + toPaise(e.amount), 0));
  }, [siteSummaryRpc, loadedTabs, totals.expense, expenses]);

  const labourByTrade = useMemo(() => aggregateLabourByTrade(laborRows), [laborRows]);

  const totalWorkerDays = useMemo(
    () => laborRows.reduce((sum, r) => sum + calculateRecordLaborCount(r), 0),
    [laborRows],
  );

  const labourTotal = useMemo(() => {
    if (loadedTabs.has('labour')) {
      return fromPaise(labourByTrade.reduce((sum, t) => sum + toPaise(t.value), 0));
    }
    return totals.labor;
  }, [loadedTabs, labourByTrade, totals.labor]);

  const materialStock = useMemo(
    () => computeSiteStockSummary(materials, movements),
    [materials, movements],
  );

  const expenseByCategory = useMemo(() => aggregateExpensesByCategory(expenses), [expenses]);

  const ensureSiteSummaryForExport = useCallback(async () => {
    if (loadedTabsRef.current.tabs.has('site') && siteSummary.length > 0) {
      return { summary: siteSummary, total: totals.total };
    }
    const rpcSummary = await fetchSiteSummaryViaRpc({
      userId,
      selectedSiteId,
      dateRange,
    });
    if (rpcSummary !== null) {
      const total = fromPaise(rpcSummary.reduce((sum, s) => sum + toPaise(s.total), 0));
      return { summary: rpcSummary, total };
    }
    return { summary: siteSummary, total: totals.total };
  }, [siteSummary, totals.total, userId, selectedSiteId, dateRange]);

  const handleExportPdf = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const [{ summary, total }, laborData] = await Promise.all([
        ensureSiteSummaryForExport(),
        loadedTabsRef.current.tabs.has('labour')
          ? Promise.resolve(laborRows)
          : fetchLaborForRange(),
      ]);
      const workerDays = laborData.reduce((sum, r) => sum + calculateRecordLaborCount(r), 0);
      const html = buildCostReportPdfHtml({
        siteSummary: summary,
        dateRange,
        grandTotal: total,
        totalWorkerDays: workerDays,
      });
      const fileSuffix = dateRange.isAllTime
        ? 'All_Time'
        : `${dateRange.start}_${dateRange.end}`;
      await exportHtmlAsPdf(html, `GRN_Report_${fileSuffix}`);
    } catch (err) {
      toast.error('Export Failed', parseAppError(err, 'Could not export PDF.').message);
    } finally {
      setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const { summary } = await ensureSiteSummaryForExport();
      const laborSum = fromPaise(summary.reduce((s, i) => s + toPaise(i.labor), 0));
      const matSum = fromPaise(summary.reduce((s, i) => s + toPaise(i.material), 0));
      const expSum = fromPaise(summary.reduce((s, i) => s + toPaise(i.expense), 0));
      const grandSum = fromPaise(toPaise(laborSum) + toPaise(matSum) + toPaise(expSum));

      const headers = ['Site', 'Labour Cost', 'Material Cost', 'Expense Cost', 'Total Cost'];
      const rows = [
        ...summary.map((s) => [s.name, s.labor, s.material, s.expense, s.total]),
        ['TOTAL', laborSum, matSum, expSum, grandSum],
      ];
      const fileSuffix = dateRange.isAllTime
        ? 'All_Time'
        : `${dateRange.start}_${dateRange.end}`;
      await exportRowsAsCsv(headers, rows, `GRN_Report_${fileSuffix}`);
      toast.success('Excel (CSV) Exported', 'Report ready to share');
    } catch (err) {
      toast.error('Export Failed', parseAppError(err, 'Could not export CSV.').message);
    } finally {
      setExporting(false);
    }
  };

  const visibleSites = siteSummary.slice(0, siteVisibleCount);
  const visibleMaterials = materialStock.slice(0, materialVisibleCount);

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Reports & Analytics"
        subtitle={dateRange.isAllTime ? 'All Time' : `${dateRange.start} to ${dateRange.end}`}
        showMenu={!params.siteId}
        showBack={Boolean(params.siteId)}
        showSearch
      />

      <View style={styles.controlsWrap}>
        <View style={styles.siteAndPeriodRow}>
          <View style={{ flex: 1 }}>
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
            style={({ pressed }) => [styles.periodSelectBtn, pressed && { opacity: 0.75 }]}
          >
            <CalendarIcon size={14} color={Colors.light.brand} />
            <Text style={styles.periodSelectText}>{currentPeriodLabel}</Text>
            <ChevronDown size={15} color={Colors.light.brand} />
          </Pressable>
        </View>

        {period === 'custom' && (
          <View style={styles.customDateRow}>
            <Pressable onPress={() => setPickingDateFor('start')} style={styles.customDateBtn}>
              <CalendarIcon size={13} color={Colors.light.brand} />
              <Text style={styles.customDateText}>From: {customStart}</Text>
            </Pressable>
            <Pressable onPress={() => setPickingDateFor('end')} style={styles.customDateBtn}>
              <CalendarIcon size={13} color={Colors.light.brand} />
              <Text style={styles.customDateText}>To: {customEnd}</Text>
            </Pressable>
          </View>
        )}

        {/* 4 Report Tabs */}
        <AppTabs
          tabs={[
            { key: 'site', label: 'Site-wise' },
            { key: 'material', label: 'Material' },
            { key: 'labour', label: 'Labour' },
            { key: 'expense', label: 'Expense' },
          ]}
          activeKey={activeTab}
          onSelect={setActiveTab}
          variant="equal"
          style={styles.reportTabs}
        />
      </View>

      {loading && !refreshing ? (
        <View style={styles.skeletonWrap}>
          <ReportsSkeleton tab={activeTab} />
        </View>
      ) : error ? (
        <ErrorState
          title="Unable to load reports"
          message={error}
          onRetry={() => void fetchTabData(activeTab, true)}
        />
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          {activeTab === 'site' && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Cost Distribution</Text>
                <DonutChart
                  data={[
                    { label: 'Labour', value: totals.labor, color: Colors.light.brand, formattedValue: formatCurrency(totals.labor) },
                    { label: 'Materials', value: totals.material, color: Colors.light.success, formattedValue: formatCurrency(totals.material) },
                    { label: 'Expenses', value: totals.expense, color: Colors.light.accent, formattedValue: formatCurrency(totals.expense) },
                  ]}
                  totalValue={totals.total}
                  centerValue={formatCurrency(totals.total)}
                  centerLabel="Total Cost"
                  size={140}
                  strokeWidth={15}
                />
              </View>

              <View style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.cardTitle}>Site Summary</Text>
                  <View style={styles.countBadge}>
                    <Text style={styles.countBadgeText}>
                      {siteSummary.length} {siteSummary.length === 1 ? 'site' : 'sites'}
                    </Text>
                  </View>
                </View>

                {visibleSites.map((s, idx) => (
                  <Pressable
                    key={s.siteId}
                    onPress={() => router.push(`/(app)/sites/${s.siteId}` as never)}
                    style={({ pressed }) => [
                      styles.rowItem,
                      idx === visibleSites.length - 1 && styles.rowItemLast,
                      pressed && styles.rowItemPressed,
                    ]}
                  >
                    <View style={styles.rowTextWrap}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {s.name}
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        Labour: {formatCurrency(s.labor)} • Mat: {formatCurrency(s.material)} • Exp: {formatCurrency(s.expense)}
                      </Text>
                    </View>
                    <View style={styles.rowRight}>
                      <Text style={styles.rowAmount}>{formatCurrency(s.total)}</Text>
                      <ChevronRight size={15} color={Colors.light.textMuted} />
                    </View>
                  </Pressable>
                ))}

                {siteSummary.length > siteVisibleCount && (
                  <View style={styles.showMoreWrap}>
                    <Button
                      title={`Show More (${siteSummary.length - siteVisibleCount} remaining)`}
                      variant="outline"
                      onPress={() => setSiteVisibleCount((prev) => prev + PAGE_SIZE)}
                    />
                  </View>
                )}

                {siteSummary.length === 0 && (
                  <Text style={styles.emptyText}>No site records in this date range.</Text>
                )}
              </View>
            </>
          )}

          {activeTab === 'material' && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Material Purchases ({materials.length})</Text>
                <Text style={styles.bigMetric}>{formatCurrency(materialTotal)}</Text>
                <Text style={styles.metricSub}>Total purchase value in selected period</Text>
              </View>

              <View style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.cardTitle}>Stock & Usage Summary</Text>
                  <View style={styles.countBadge}>
                    <Text style={styles.countBadgeText}>{materialStock.length} items</Text>
                  </View>
                </View>
                {visibleMaterials.map((m, idx) => (
                  <View
                    key={m.key}
                    style={[
                      styles.rowItem,
                      idx === visibleMaterials.length - 1 && styles.rowItemLast,
                    ]}
                  >
                    <View style={styles.rowTextWrap}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {m.name}
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {m.siteName} • Purchased: {m.totalPurchased} {m.unit} • Used: {m.totalUsed} {m.unit}
                      </Text>
                    </View>
                    <Text style={styles.rowAmount}>
                      {m.availableQuantity} {m.unit}
                    </Text>
                  </View>
                ))}
                {materialStock.length > materialVisibleCount && (
                  <View style={styles.showMoreWrap}>
                    <Button
                      title={`Show More (${materialStock.length - materialVisibleCount} remaining)`}
                      variant="outline"
                      onPress={() => setMaterialVisibleCount((prev) => prev + PAGE_SIZE)}
                    />
                  </View>
                )}
                {materialStock.length === 0 && (
                  <Text style={styles.emptyText}>No material records in this date range.</Text>
                )}
              </View>
            </>
          )}

          {activeTab === 'labour' && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Labour Attendance Summary</Text>
                <View style={styles.statPair}>
                  <View>
                    <Text style={styles.metricSub}>Total Worker-Days</Text>
                    <Text style={styles.bigMetric}>{totalWorkerDays}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.metricSub}>Total Labour Cost</Text>
                    <Text style={styles.bigMetric}>{formatCurrency(labourTotal)}</Text>
                  </View>
                </View>
                <Button
                  title="Open Weekly Salary Report"
                  variant="outline"
                  onPress={() =>
                    router.push({
                      pathname: '/(app)/labor/weekly',
                      params: selectedSiteId !== 'all' ? { siteId: selectedSiteId } : {},
                    } as never)
                  }
                  icon={<ArrowRight size={15} color={Colors.light.brand} />}
                />
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Trade-wise Cost Breakdown</Text>
                {labourByTrade.length > 0 ? (
                  <DonutChart
                    data={labourByTrade}
                    totalValue={labourTotal}
                    centerValue={formatCurrency(labourTotal)}
                    centerLabel="Labour"
                    size={136}
                    strokeWidth={14}
                  />
                ) : (
                  <Text style={styles.emptyText}>No labour records in this date range.</Text>
                )}
              </View>
            </>
          )}

          {activeTab === 'expense' && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Expense Category Summary</Text>
                {expenseByCategory.length > 0 ? (
                  <DonutChart
                    data={expenseByCategory}
                    totalValue={expenseTotal}
                    centerValue={formatCurrency(expenseTotal)}
                    centerLabel="Expenses"
                    size={136}
                    strokeWidth={14}
                  />
                ) : (
                  <Text style={styles.emptyText}>No expenses recorded in this date range.</Text>
                )}
              </View>

              <View style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.cardTitle}>Category Breakdown</Text>
                  <View style={styles.countBadge}>
                    <Text style={styles.countBadgeText}>{expenseByCategory.length} categories</Text>
                  </View>
                </View>
                {expenseByCategory.map((c, idx) => (
                  <View
                    key={c.label}
                    style={[
                      styles.rowItem,
                      idx === expenseByCategory.length - 1 && styles.rowItemLast,
                    ]}
                  >
                    <View style={styles.rowTextWrap}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {c.label}
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        Paid: {formatCurrency(c.paid)} • Pending: {formatCurrency(c.pending)}
                      </Text>
                    </View>
                    <Text style={styles.rowAmount}>{formatCurrency(c.value)}</Text>
                  </View>
                ))}
                {expenseByCategory.length === 0 && (
                  <Text style={styles.emptyText}>No category breakdown for this date range.</Text>
                )}
              </View>
            </>
          )}
        </ScrollView>
      )}

      {!error && (
        <View style={styles.exportBar}>
          <Button
            title="Export PDF"
            variant="outline"
            onPress={handleExportPdf}
            disabled={exporting || loading}
            icon={<FileDown size={16} color={Colors.light.brand} />}
            style={{ flex: 1 }}
          />
          <Button
            title="Export Excel"
            onPress={handleExportCsv}
            disabled={exporting || loading}
            icon={<FileSpreadsheet size={16} color={Colors.light.onPrimary} />}
            style={{ flex: 1 }}
          />
        </View>
      )}

      <Modal
        visible={Boolean(pickingDateFor)}
        transparent
        animationType="fade"
        onRequestClose={() => setPickingDateFor(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.dateCard}>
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
      <Modal
        visible={periodModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPeriodModalVisible(false)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable style={{ flex: 1 }} onPress={() => setPeriodModalVisible(false)} />
          <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Select Period</Text>
              <Pressable onPress={() => setPeriodModalVisible(false)} style={styles.sheetClose}>
                <X size={20} color={Colors.light.textSecondary} />
              </Pressable>
            </View>
            {PERIOD_OPTIONS.map((opt) => {
              const active = opt.key === period;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => {
                    setPeriod(opt.key);
                    setPeriodModalVisible(false);
                  }}
                  style={[styles.sheetOption, active && styles.sheetOptionActive]}
                >
                  <Text style={[styles.sheetOptionText, active && styles.sheetOptionTextActive]}>
                    {opt.label}
                  </Text>
                  {active && <Check size={18} color={Colors.light.brand} />}
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  controlsWrap: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    gap: 8,
    backgroundColor: Colors.light.background,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    paddingBottom: 8,
  },
  customDateRow: { flexDirection: 'row', gap: 8 },
  customDateBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  customDateText: { ...Typography.caption, fontWeight: '600', color: Colors.light.text },
  reportTabs: { marginHorizontal: -Spacing.md, marginBottom: -Spacing.sm },
  skeletonWrap: { flex: 1 },
  scroll: { flex: 1, backgroundColor: Colors.light.background },
  scrollContent: { padding: Spacing.md, gap: Spacing.md, paddingBottom: Spacing.lg },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    gap: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: { ...Typography.cardTitle, color: Colors.light.brand },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.borderSubtle,
  },
  countBadgeText: {
    ...Typography.caption,
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  bigMetric: { ...Typography.pageTitle, fontSize: 22, color: Colors.light.text },
  metricSub: { ...Typography.caption, color: Colors.light.textSecondary },
  statPair: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
    gap: 8,
  },
  rowItemLast: {
    borderBottomWidth: 0,
    paddingBottom: 2,
  },
  rowItemPressed: {
    opacity: 0.72,
  },
  rowTextWrap: { flex: 1, minWidth: 0 },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rowTitle: { ...Typography.secondary, fontWeight: '700', color: Colors.light.text },
  rowSub: { ...Typography.caption, fontSize: 11, color: Colors.light.textSecondary, marginTop: 2 },
  rowAmount: { ...Typography.secondary, fontWeight: '700', color: Colors.light.brand },
  showMoreWrap: { marginTop: Spacing.xs, alignItems: 'center' },
  emptyText: { ...Typography.secondary, color: Colors.light.textSecondary, textAlign: 'center', paddingVertical: 12 },
  exportBar: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    backgroundColor: Colors.light.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
  modalBackdrop: { flex: 1, backgroundColor: Colors.light.backdrop, justifyContent: 'center', padding: Spacing.lg },
  dateCard: { backgroundColor: Colors.light.surface, borderRadius: Radius.xl, padding: Spacing.md, gap: Spacing.sm },
  siteAndPeriodRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  periodSelectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: TouchTargets.min,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  periodSelectText: { ...Typography.caption, fontWeight: '700', color: Colors.light.text },
  sheetBackdrop: { flex: 1, backgroundColor: Colors.light.backdrop, justifyContent: 'flex-end' },
  sheetCard: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    marginBottom: Spacing.sm,
  },
  sheetTitle: { ...Typography.sectionTitle, color: Colors.light.text },
  sheetClose: { width: TouchTargets.min, height: TouchTargets.min, alignItems: 'center', justifyContent: 'center' },
  sheetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: Radius.md,
    marginBottom: 4,
  },
  sheetOptionActive: { backgroundColor: Colors.light.brandBg },
  sheetOptionText: { ...Typography.cardTitle, fontSize: 15, color: Colors.light.text },
  sheetOptionTextActive: { color: Colors.light.brand, fontWeight: '700' },
});
