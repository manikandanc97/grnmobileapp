import React, { useState, useEffect, useMemo, useCallback } from 'react';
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
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { useSites } from '@/hooks/useSites';
import { supabase } from '@/lib/supabase';
import {
  LABOR_TRADES,
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  calculateTradeCost,
} from '@/lib/laborShifts';
import {
  getMaterials,
  getMaterialMovements,
  computeSiteStockSummary,
} from '@/services/materials';
import { getExpenses, ExpenseWithSite } from '@/services/expenses';
import { SiteLaborDailyRow, MaterialMovementRow } from '@/types/database';
import { MaterialItem } from '@/types/dashboard';
import { formatCurrency } from '@/lib/finance';
import { exportHtmlAsPdf, exportRowsAsCsv, escapeHtml } from '@/lib/exportUtils';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { Colors, Spacing, Typography, Radius, Shadows, TouchTargets } from '@/constants/theme';

type ReportTab = 'site' | 'material' | 'labour' | 'expense';
type PeriodFilter = 'daily' | 'weekly' | 'monthly' | 'custom';

const PERIOD_OPTIONS: { key: PeriodFilter; label: string }[] = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'custom', label: 'Custom' },
];

const CHART_COLORS = [
  Colors.light.brand,
  Colors.light.accent,
  Colors.light.success,
  Colors.light.brandSecondary,
  Colors.light.warning,
  Colors.light.textSecondary,
];

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function ReportsScreen() {
  const params = useLocalSearchParams<{ siteId?: string }>();
  const { sites } = useSites();

  const [userSiteId, setUserSiteId] = useState<string>('');
  const selectedSiteId = userSiteId || params.siteId || 'all';

  const [activeTab, setActiveTab] = useState<ReportTab>('site');
  const [period, setPeriod] = useState<PeriodFilter>('monthly');
  const [periodModalVisible, setPeriodModalVisible] = useState(false);
  const insets = useSafeAreaInsets();
  const currentPeriodLabel = PERIOD_OPTIONS.find((p) => p.key === period)?.label || 'Monthly';

  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return toYmd(d);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => toYmd(new Date()));
  const [pickingDateFor, setPickingDateFor] = useState<'start' | 'end' | null>(null);

  const dateRange = useMemo(() => {
    const now = new Date();
    const end = toYmd(now);
    if (period === 'daily') return { start: end, end };
    if (period === 'weekly') {
      const s = new Date(now);
      const day = s.getDay();
      s.setDate(s.getDate() - (day === 0 ? 6 : day - 1));
      return { start: toYmd(s), end };
    }
    if (period === 'monthly') {
      return { start: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`, end };
    }
    return { start: customStart <= customEnd ? customStart : customEnd, end: customEnd >= customStart ? customEnd : customStart };
  }, [period, customStart, customEnd]);

  const [laborRows, setLaborRows] = useState<SiteLaborDailyRow[]>([]);
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [movements, setMovements] = useState<MaterialMovementRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseWithSite[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const fetchReportData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const siteFilter = selectedSiteId === 'all' ? undefined : selectedSiteId;

      let laborQ = supabase
        .from('site_labor_daily')
        .select('*')
        .gte('work_date', dateRange.start)
        .lte('work_date', dateRange.end)
        .order('work_date', { ascending: false });
      if (siteFilter) laborQ = laborQ.eq('site_id', siteFilter);

      const [laborRes, mats, mvs, exps] = await Promise.all([
        laborQ,
        getMaterials(siteFilter),
        getMaterialMovements(siteFilter),
        getExpenses(siteFilter),
      ]);

      if (laborRes.error) throw laborRes.error;

      setLaborRows(laborRes.data || []);
      setMaterials(
        mats.filter((m) => {
          const dStr = m.purchaseDate || (m.createdAt ? m.createdAt.split('T')[0] : '');
          if (!dStr) return true;
          return dStr >= dateRange.start && dStr <= dateRange.end;
        })
      );
      setMovements(
        mvs.filter((mv) => mv.movement_date >= dateRange.start && mv.movement_date <= dateRange.end)
      );
      setExpenses(
        exps.filter((e) => e.expense_date >= dateRange.start && e.expense_date <= dateRange.end)
      );
    } catch (err) {
      setError(parseAppError(err, 'Failed to load report data.').message);
    } finally {
      setLoading(false);
    }
  }, [selectedSiteId, dateRange.start, dateRange.end]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchReportData();
  }, [fetchReportData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchReportData();
    setRefreshing(false);
  };

  // Site-wise Aggregation
  const siteSummary = useMemo(() => {
    const map = new Map<string, { siteId: string; name: string; labor: number; material: number; expense: number; total: number }>();
    sites.forEach((s) => {
      if (selectedSiteId === 'all' || s.id === selectedSiteId) {
        map.set(s.id, { siteId: s.id, name: s.name, labor: 0, material: 0, expense: 0, total: 0 });
      }
    });

    laborRows.forEach((r) => {
      const entry = map.get(r.site_id);
      if (entry) {
        const c = calculateRecordLaborCost(r);
        entry.labor += c;
        entry.total += c;
      }
    });
    materials.forEach((m) => {
      const entry = map.get(m.siteId);
      if (entry) {
        entry.material += m.totalCost;
        entry.total += m.totalCost;
      }
    });
    expenses.forEach((e) => {
      const entry = map.get(e.site_id);
      if (entry) {
        entry.expense += Number(e.amount || 0);
        entry.total += Number(e.amount || 0);
      }
    });

    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [sites, selectedSiteId, laborRows, materials, expenses]);

  const totals = useMemo(() => {
    const labor = siteSummary.reduce((s, i) => s + i.labor, 0);
    const material = siteSummary.reduce((s, i) => s + i.material, 0);
    const expense = siteSummary.reduce((s, i) => s + i.expense, 0);
    return { labor, material, expense, total: labor + material + expense };
  }, [siteSummary]);

  // Labour Trade Aggregation
  const labourByTrade = useMemo(() => {
    return LABOR_TRADES.map((t, idx) => {
      const cost = laborRows.reduce((sum, r) => sum + calculateTradeCost(r, t.key), 0);
      return {
        key: t.key,
        label: t.label,
        value: Math.round((cost + Number.EPSILON) * 100) / 100,
        color: CHART_COLORS[idx % CHART_COLORS.length],
        formattedValue: formatCurrency(cost),
      };
    }).filter((x) => x.value > 0);
  }, [laborRows]);

  const totalWorkerDays = useMemo(
    () => laborRows.reduce((sum, r) => sum + calculateRecordLaborCount(r), 0),
    [laborRows]
  );

  // Material Stock & Purchase Aggregation
  const materialStock = useMemo(
    () => computeSiteStockSummary(materials, movements),
    [materials, movements]
  );

  // Expense Category Aggregation
  const expenseByCategory = useMemo(() => {
    const map = new Map<string, { label: string; value: number; paid: number; pending: number }>();
    expenses.forEach((e) => {
      const cat = e.category || 'Other';
      const cur = map.get(cat) || { label: cat, value: 0, paid: 0, pending: 0 };
      const amt = Number(e.amount || 0);
      cur.value += amt;
      if (e.payment_status === 'Pending') cur.pending += amt;
      else cur.paid += amt;
      map.set(cat, cur);
    });
    return Array.from(map.values())
      .sort((a, b) => b.value - a.value)
      .map((item, idx) => ({
        ...item,
        color: CHART_COLORS[idx % CHART_COLORS.length],
        formattedValue: formatCurrency(item.value),
      }));
  }, [expenses]);

  const handleExportPdf = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const siteRowsHtml = siteSummary
        .map(
          (s) => `<tr>
            <td>${escapeHtml(s.name)}</td>
            <td style="text-align:right;">${escapeHtml(formatCurrency(s.labor))}</td>
            <td style="text-align:right;">${escapeHtml(formatCurrency(s.material))}</td>
            <td style="text-align:right;">${escapeHtml(formatCurrency(s.expense))}</td>
            <td style="text-align:right;font-weight:bold;">${escapeHtml(formatCurrency(s.total))}</td>
          </tr>`
        )
        .join('');

      const html = `
        <html>
          <head>
            <style>
              body { font-family: sans-serif; padding: 20px; color: #173C43; }
              h1 { color: #07566A; margin-bottom: 4px; }
              .meta { color: #607376; font-size: 13px; margin-bottom: 16px; }
              table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 12px; }
              th, td { border: 1px solid #DFE7E3; padding: 8px; }
              th { background: #07566A; color: #FFFFFF; text-align: left; }
            </style>
          </head>
          <body>
            <h1>GRN Construction — Project Cost Report</h1>
            <div class="meta">Period: ${escapeHtml(dateRange.start)} to ${escapeHtml(dateRange.end)}</div>
            <table>
              <thead><tr><th>Site</th><th>Labour</th><th>Materials</th><th>Expenses</th><th>Total</th></tr></thead>
              <tbody>${siteRowsHtml}</tbody>
            </table>
            <p><strong>Grand Total:</strong> ${escapeHtml(formatCurrency(totals.total))} (Worker-Days: ${totalWorkerDays})</p>
          </body>
        </html>
      `;
      await exportHtmlAsPdf(html, `GRN_Report_${dateRange.start}_${dateRange.end}`);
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
      await exportRowsAsCsv(headers, rows, `GRN_Report_${dateRange.start}_${dateRange.end}`);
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
        subtitle={`${dateRange.start} to ${dateRange.end}`}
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
        <View style={styles.loadingWrap}>
          <LoadingSkeleton type="card" height={180} />
          <LoadingSkeleton type="card" height={140} />
        </View>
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
                {materialStock.map((m) => (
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

          {/* Export Buttons */}
          <View style={styles.exportRow}>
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
        </ScrollView>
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
  exportRow: { flexDirection: 'row', gap: 10 },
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
