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
import { FileDown, FileSpreadsheet, Calendar as CalendarIcon, ArrowRight, ChevronDown, Check, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { DonutChart } from '@/components/ui/DonutChart';
import { Button } from '@/components/ui/Button';
import { ReportsSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';
import { useAuth } from '@/providers/AuthProvider';
import { useSites } from '@/hooks/useSites';
import { getSitesWithCache } from '@/services/sites';
import { supabase } from '@/lib/supabase';
import { calculateRecordLaborCount } from '@/lib/laborShifts';
import {
  getMaterialsWithCache,
  getMaterialMovements,
  computeSiteStockSummary,
} from '@/services/materials';
import { getExpensesWithCache, ExpenseWithSite } from '@/services/expenses';
import { SiteLaborDailyRow, MaterialMovementRow } from '@/types/database';
import { MaterialItem } from '@/types/dashboard';
import { formatCurrency } from '@/lib/finance';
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
import { toast } from '@/lib/toast';
import { Colors, Spacing, Typography, Radius, Shadows, TouchTargets } from '@/constants/theme';

type ReportTab = 'site' | 'material' | 'labour' | 'expense';

const PERIOD_OPTIONS: { key: PeriodFilter; label: string }[] = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'all', label: 'All Time' },
  { key: 'custom', label: 'Custom' },
];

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
    [period, customStart, customEnd]
  );

  const [laborRows, setLaborRows] = useState<SiteLaborDailyRow[]>([]);
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [movements, setMovements] = useState<MaterialMovementRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseWithSite[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [materialVisibleCount, setMaterialVisibleCount] = useState(20);
  const hasLoadedOnceRef = useRef(false);
  const requestIdRef = useRef(0);

  const fetchReportData = useCallback(async () => {
    if (period === 'custom' && !dateRangeValidation.valid) {
      setError(dateRangeValidation.error || 'Start date cannot be after end date.');
      setLoading(false);
      return;
    }
    const myRequestId = ++requestIdRef.current;
    if (!hasLoadedOnceRef.current) {
      setLoading(true);
    }
    setError(null);
    try {
      const siteFilter = selectedSiteId === 'all' ? undefined : selectedSiteId;

      let laborQ = supabase
        .from('site_labor_daily')
        .select('*')
        .order('work_date', { ascending: false });
      if (!dateRange.isAllTime) {
        laborQ = laborQ.gte('work_date', dateRange.start).lte('work_date', dateRange.end);
      }
      if (siteFilter) laborQ = laborQ.eq('site_id', siteFilter);

      const [laborRes, matsRes, mvs, expsRes, activeSitesList] = await Promise.all([
        laborQ,
        getMaterialsWithCache(siteFilter, userId),
        getMaterialMovements(siteFilter),
        getExpensesWithCache(siteFilter, userId),
        siteFilter
          ? Promise.resolve([{ id: siteFilter }])
          : getSitesWithCache(userId).then((r) => r.data),
      ]);

      if (requestIdRef.current !== myRequestId) return;
      if (laborRes.error) throw laborRes.error;

      const mats = matsRes.data;
      const exps = expsRes.data;
      const activeSiteIds = new Set(activeSitesList.map((s: { id: string }) => s.id));

      setLaborRows((laborRes.data || []).filter((l) => activeSiteIds.has(l.site_id)));
      setMaterials(
        mats.filter((m) => activeSiteIds.has(m.siteId) && isMaterialInReportRange(m, dateRange))
      );
      setMovements(
        mvs.filter(
          (mv) => activeSiteIds.has(mv.site_id) && isDateStrInRange(mv.movement_date, dateRange)
        )
      );
      setExpenses(
        exps.filter((e) => activeSiteIds.has(e.site_id) && isDateStrInRange(e.expense_date, dateRange))
      );
      hasLoadedOnceRef.current = true;
    } catch (err) {
      if (requestIdRef.current === myRequestId) {
        setError(parseAppError(err, 'Failed to load report data.').message);
      }
    } finally {
      if (requestIdRef.current === myRequestId) {
        setLoading(false);
      }
    }
  }, [selectedSiteId, dateRange, userId, period, dateRangeValidation]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchReportData();
  }, [fetchReportData]);

  useEffect(() => {
    const unsub = dataSync.subscribe('materials', () => {
      void fetchReportData();
    });
    return unsub;
  }, [fetchReportData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchReportData();
    setRefreshing(false);
  };

  const siteSummary = useMemo(
    () => aggregateSiteCostSummary({ sites, selectedSiteId, laborRows, materials, expenses }),
    [sites, selectedSiteId, laborRows, materials, expenses]
  );

  const totals = useMemo(() => {
    const labor = siteSummary.reduce((s, i) => s + i.labor, 0);
    const material = siteSummary.reduce((s, i) => s + i.material, 0);
    const expense = siteSummary.reduce((s, i) => s + i.expense, 0);
    return { labor, material, expense, total: labor + material + expense };
  }, [siteSummary]);

  const labourByTrade = useMemo(() => aggregateLabourByTrade(laborRows), [laborRows]);

  const totalWorkerDays = useMemo(
    () => laborRows.reduce((sum, r) => sum + calculateRecordLaborCount(r), 0),
    [laborRows]
  );

  const materialStock = useMemo(
    () => computeSiteStockSummary(materials, movements),
    [materials, movements]
  );

  const expenseByCategory = useMemo(() => aggregateExpensesByCategory(expenses), [expenses]);

  const handleExportPdf = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const html = buildCostReportPdfHtml({
        siteSummary,
        dateRange,
        grandTotal: totals.total,
        totalWorkerDays,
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
      const headers = ['Site', 'Labour Cost', 'Material Cost', 'Expense Cost', 'Total Cost'];
      const rows = [
        ...siteSummary.map((s) => [s.name, s.labor, s.material, s.expense, s.total]),
        ['TOTAL', totals.labor, totals.material, totals.expense, totals.total],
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
        <View style={styles.tabRow}>
          {(
            [
              { key: 'site', label: 'Site-wise' },
              { key: 'material', label: 'Material' },
              { key: 'labour', label: 'Labour' },
              { key: 'expense', label: 'Expense' },
            ] as { key: ReportTab; label: string }[]
          ).map((t) => {
            const active = activeTab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setActiveTab(t.key)}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {loading && !refreshing ? (
        <ReportsSkeleton tab={activeTab} />
      ) : error ? (
        <ErrorState title="Unable to load reports" message={error} onRetry={fetchReportData} />
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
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
                <Text style={styles.cardTitle}>Site Summary</Text>
                {siteSummary.map((s) => (
                  <View key={s.siteId} style={styles.rowItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{s.name}</Text>
                      <Text style={styles.rowSub}>
                        Labour: {formatCurrency(s.labor)} • Mat: {formatCurrency(s.material)} • Exp: {formatCurrency(s.expense)}
                      </Text>
                    </View>
                    <Text style={styles.rowAmount}>{formatCurrency(s.total)}</Text>
                  </View>
                ))}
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
                <Text style={styles.bigMetric}>{formatCurrency(totals.material)}</Text>
                <Text style={styles.metricSub}>Total purchase value in selected period</Text>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Stock & Usage Summary</Text>
                {materialStock.slice(0, materialVisibleCount).map((m) => (
                  <View key={m.key} style={styles.rowItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{m.name}</Text>
                      <Text style={styles.rowSub}>
                        {m.siteName} • Purchased: {m.totalPurchased} {m.unit} • Used: {m.totalUsed} {m.unit}
                      </Text>
                    </View>
                    <Text style={styles.rowAmount}>
                      {m.availableQuantity} {m.unit}
                    </Text>
                  </View>
                ))}
                {materialStock.length > materialVisibleCount && (
                  <View style={{ marginTop: Spacing.sm, alignItems: 'center' }}>
                    <Button
                      title={`Show More (${materialStock.length - materialVisibleCount} remaining)`}
                      variant="outline"
                      onPress={() => setMaterialVisibleCount((prev) => prev + 20)}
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
                    <Text style={styles.bigMetric}>{formatCurrency(totals.labor)}</Text>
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
                    totalValue={totals.labor}
                    centerValue={formatCurrency(totals.labor)}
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
                    totalValue={totals.expense}
                    centerValue={formatCurrency(totals.expense)}
                    centerLabel="Expenses"
                    size={136}
                    strokeWidth={14}
                  />
                ) : (
                  <Text style={styles.emptyText}>No expenses recorded in this date range.</Text>
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Category Breakdown</Text>
                {expenseByCategory.map((c) => (
                  <View key={c.label} style={styles.rowItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{c.label}</Text>
                      <Text style={styles.rowSub}>
                        Paid: {formatCurrency(c.paid)} • Pending: {formatCurrency(c.pending)}
                      </Text>
                    </View>
                    <Text style={styles.rowAmount}>{formatCurrency(c.value)}</Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </ScrollView>
      )}

      {!loading && !error && (
        <View style={styles.exportBar}>
          <Button
            title="Export PDF"
            variant="outline"
            onPress={handleExportPdf}
            disabled={exporting}
            icon={<FileDown size={16} color={Colors.light.brand} />}
            style={{ flex: 1 }}
          />
          <Button
            title="Export Excel"
            onPress={handleExportCsv}
            disabled={exporting}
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
  periodRow: { gap: 6 },
  periodChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  periodChipActive: {
    backgroundColor: Colors.light.brand,
    borderColor: Colors.light.brand,
  },
  periodChipText: { ...Typography.caption, fontWeight: '600', color: Colors.light.textSecondary },
  periodChipTextActive: { color: Colors.light.onPrimary },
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
  tabRow: { flexDirection: 'row', gap: 6 },
  tabBtn: {
    flex: 1,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBtnActive: { backgroundColor: Colors.light.brand, borderColor: Colors.light.brand },
  tabText: { ...Typography.caption, fontWeight: '700', color: Colors.light.textSecondary },
  tabTextActive: { color: Colors.light.onPrimary },
  loadingWrap: { padding: Spacing.md, gap: Spacing.md },
  scroll: { flex: 1 },
  scrollContent: { padding: Spacing.md, gap: Spacing.md, paddingBottom: Spacing.xl },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    gap: 10,
    ...Shadows.sm,
  },
  cardTitle: { ...Typography.cardTitle, color: Colors.light.brand },
  bigMetric: { ...Typography.pageTitle, fontSize: 22, color: Colors.light.text },
  metricSub: { ...Typography.caption, color: Colors.light.textSecondary },
  statPair: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
    gap: 8,
  },
  rowTitle: { ...Typography.secondary, fontWeight: '700', color: Colors.light.text },
  rowSub: { ...Typography.caption, fontSize: 11, color: Colors.light.textSecondary, marginTop: 2 },
  rowAmount: { ...Typography.secondary, fontWeight: '700', color: Colors.light.brand },
  emptyText: { ...Typography.secondary, color: Colors.light.textSecondary, textAlign: 'center', paddingVertical: 12 },
  exportBar: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    backgroundColor: Colors.light.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    shadowColor: Colors.light.text,
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 4,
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
    ...Shadows.sm,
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
