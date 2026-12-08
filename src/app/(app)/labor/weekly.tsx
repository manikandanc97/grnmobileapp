import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  RefreshControl,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  FileDown,
  FileSpreadsheet,
} from 'lucide-react-native';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { WeeklySalarySkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';
import { Button } from '@/components/ui/Button';
import { useSites } from '@/hooks/useSites';
import {
  getSiteLaborHistory,
  SiteLaborDailyRow,
} from '@/services/siteLabor';
import { LABOR_TRADES } from '@/lib/laborShifts';
import {
  WEEKDAYS,
  TradeFilter,
  getMondayOfWeek,
  formatShortDate,
  buildWeekDates,
  computeMasonryWeeklySummary,
  computePaintingWeeklySummary,
  computeOtherTradesWeeklySummary,
  buildWeeklySalaryPdfHtml,
  buildWeeklySalaryCsvRows,
} from '@/lib/weeklySalaryCalculations';
import { formatCurrency, sumCurrency } from '@/lib/finance';
import { exportHtmlAsPdf, exportRowsAsCsv } from '@/lib/exportUtils';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { Colors, Spacing, Typography, Radius } from '@/constants/theme';

export default function WeeklySalaryScreen() {
  const params = useLocalSearchParams<{ siteId?: string }>();
  const { sites } = useSites();
  const [userSiteSelection, setUserSiteSelection] = useState<{ routeSiteId?: string; siteId: string } | null>(null);
  const userSiteId = userSiteSelection && userSiteSelection.routeSiteId === params.siteId ? userSiteSelection.siteId : '';
  const setUserSiteId = useCallback(
    (siteId: string) => setUserSiteSelection({ routeSiteId: params.siteId, siteId }),
    [params.siteId],
  );
  const selectedSiteId = useMemo(() => {
    if (userSiteId) return userSiteId;
    if (params.siteId) return params.siteId;
    const firstActive = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return firstActive?.id || sites[0]?.id || '';
  }, [userSiteId, params.siteId, sites]);

  const [weekStart, setWeekStart] = useState<Date>(() => getMondayOfWeek(new Date()));
  const [holidayDay, setHolidayDay] = useState<number>(0); // 0 = Sunday default
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>('all');

  const [records, setRecords] = useState<SiteLaborDailyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const weekDates = useMemo(() => buildWeekDates(weekStart), [weekStart]);

  const fromDate = weekDates[0].ymd;
  const toDate = weekDates[6].ymd;

  const fetchWeekData = useCallback(async () => {
    if (!selectedSiteId) {
      setRecords([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await getSiteLaborHistory(selectedSiteId, fromDate, toDate);
      setRecords(data);
    } catch (err) {
      setError(parseAppError(err, 'Failed to load weekly labour records.').message);
    } finally {
      setLoading(false);
    }
  }, [selectedSiteId, fromDate, toDate]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchWeekData();
  }, [fetchWeekData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchWeekData();
    setRefreshing(false);
  };

  const shiftWeek = (deltaWeeks: number) => {
    setWeekStart((prev) => new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + deltaWeeks * 7));
  };

  const recordByDate = useMemo(() => {
    const map = new Map<string, SiteLaborDailyRow>();
    records.forEach((r) => map.set(r.work_date, r));
    return map;
  }, [records]);

  const masonryRows = useMemo(
    () => computeMasonryWeeklySummary(weekDates, recordByDate, holidayDay),
    [weekDates, recordByDate, holidayDay]
  );

  const paintingSummary = useMemo(
    () => computePaintingWeeklySummary(weekDates, recordByDate),
    [weekDates, recordByDate]
  );

  const otherTradesSummary = useMemo(
    () => computeOtherTradesWeeklySummary(weekDates, recordByDate),
    [weekDates, recordByDate]
  );

  const totalOthersCost = useMemo(
    () => sumCurrency(otherTradesSummary.map((t) => t.amount)),
    [otherTradesSummary]
  );

  const grandTotalCost = useMemo(() => {
    if (tradeFilter === 'masonry') return masonryRows.totalMasonryCost;
    if (tradeFilter === 'painting') return paintingSummary.totalCost;
    if (tradeFilter !== 'all') {
      return otherTradesSummary.find((t) => t.key === tradeFilter)?.amount || 0;
    }
    return sumCurrency([masonryRows.totalMasonryCost, paintingSummary.totalCost, totalOthersCost]);
  }, [tradeFilter, masonryRows.totalMasonryCost, paintingSummary.totalCost, totalOthersCost, otherTradesSummary]);

  const siteName = sites.find((s) => s.id === selectedSiteId)?.name || 'Site';

  const exportingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleExportPdf = async () => {
    if (exportingRef.current || exporting) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const html = buildWeeklySalaryPdfHtml({
        siteName,
        fromDate,
        toDate,
        holidayDay,
        masonryRows,
        paintingSummary,
        otherTradesSummary,
        grandTotalCost,
        tradeFilter,
      });
      await exportHtmlAsPdf(html, `Weekly_Salary_${siteName}_${fromDate}`);
    } catch (err) {
      if (mountedRef.current) {
        toast.error('Export Failed', parseAppError(err, 'Could not export PDF').message, undefined, `weekly-export-pdf-err:${Date.now()}`);
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    if (exportingRef.current || exporting) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const { headers, rows } = buildWeeklySalaryCsvRows({
        siteName,
        fromDate,
        toDate,
        masonryRows,
        paintingSummary,
        otherTradesSummary,
        grandTotalCost,
        tradeFilter,
      });
      await exportRowsAsCsv(headers, rows, `Weekly_Salary_${siteName}_${fromDate}`);
      if (mountedRef.current) {
        toast.success('Excel (CSV) Exported', 'File ready to share', undefined, `weekly-export-csv:${Date.now()}`);
      }
    } catch (err) {
      if (mountedRef.current) {
        toast.error('Export Failed', parseAppError(err, 'Could not export CSV').message, undefined, `weekly-export-csv-err:${Date.now()}`);
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) setExporting(false);
    }
  };

  return (
    <ScreenWrapper>
      <ScreenHeader title="Weekly Labour Salary" subtitle="Calculated from saved attendance" showBack fallback="/(app)/labor" />

      <View style={styles.controlsWrap}>
        <SiteSelectorBar
          sites={sites}
          selectedSiteId={selectedSiteId}
          onSelectSite={setUserSiteId}
        />

        {/* Week Selector */}
        <View style={styles.weekBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous week"
            hitSlop={6}
            onPress={() => shiftWeek(-1)}
            style={styles.weekArrow}
          >
            <ChevronLeft size={18} color={Colors.light.brand} />
          </Pressable>
          <View style={styles.weekCenter}>
            <CalendarIcon size={14} color={Colors.light.brand} />
            <Text style={styles.weekText}>
              {formatShortDate(fromDate)} to {formatShortDate(toDate)}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next week"
            hitSlop={6}
            onPress={() => shiftWeek(1)}
            style={styles.weekArrow}
          >
            <ChevronRight size={18} color={Colors.light.brand} />
          </Pressable>
        </View>

        {/* Trade Filter */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {([{ key: 'all', label: 'All Trades' }, ...LABOR_TRADES] as { key: TradeFilter; label: string }[]).map((t) => {
            const active = tradeFilter === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setTradeFilter(t.key)}
                style={styles.filterChipTouch}
              >
                <View style={[styles.filterChip, active && styles.filterChipActive]}>
                  <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                    {t.label}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {loading && !refreshing ? (
        <WeeklySalarySkeleton />
      ) : error ? (
        <ErrorState title="Unable to load weekly report" message={error} onRetry={fetchWeekData} />
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          {/* Configurable Weekly Holiday */}
          <View style={styles.holidayCard}>
            <Text style={styles.holidayLabel}>Weekly Holiday:</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.holidayDays}>
              {WEEKDAYS.map((dayName, idx) => {
                const active = holidayDay === idx;
                return (
                  <Pressable
                    key={dayName}
                    onPress={() => setHolidayDay(idx)}
                    style={[styles.holidayChip, active && styles.holidayChipActive]}
                  >
                    <Text style={[styles.holidayChipText, active && styles.holidayChipTextActive]}>
                      {dayName}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* Masonry Weekly Table */}
          {(tradeFilter === 'all' || tradeFilter === 'masonry') && (
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Masonry — Weekly Attendance & Salary</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={true}>
                <View style={styles.table}>
                  <View style={styles.tableHeader}>
                    <Text style={[styles.th, styles.colDay]}>Day</Text>
                    <Text style={[styles.th, styles.colNum]}>Mason</Text>
                    <Text style={[styles.th, styles.colNum]}>Male</Text>
                    <Text style={[styles.th, styles.colNum]}>Female</Text>
                    <Text style={[styles.th, styles.colCost]}>Cost</Text>
                  </View>
                  {masonryRows.rows.map((r) => (
                    <View key={r.ymd} style={styles.tableRow}>
                      <View style={styles.colDay}>
                        <Text style={styles.tdBold}>{r.dayName}</Text>
                        <Text style={styles.tdSub}>{r.displayDate}</Text>
                      </View>
                      {r.isHoliday && !r.hasMasonryWork ? (
                        <Text style={styles.holidayCell}>Holiday ({r.dayName} Off)</Text>
                      ) : (
                        <>
                          <Text style={[styles.td, styles.colNum]}>{r.masonCount}</Text>
                          <Text style={[styles.td, styles.colNum]}>{r.maleCount}</Text>
                          <Text style={[styles.td, styles.colNum]}>{r.femaleCount}</Text>
                          <Text style={[styles.tdBold, styles.colCost]}>{formatCurrency(r.cost)}</Text>
                        </>
                      )}
                    </View>
                  ))}
                </View>
              </ScrollView>
              <View style={styles.masonryTotals}>
                <Text style={styles.masonryTotalItem}>
                  Working Days: <Text style={styles.bold}>{masonryRows.workingDays}</Text>
                </Text>
                <Text style={styles.masonryTotalItem}>
                  Masonry Cost: <Text style={styles.boldBrand}>{formatCurrency(masonryRows.totalMasonryCost)}</Text>
                </Text>
              </View>
            </View>
          )}

          {/* Painting Summary */}
          {(tradeFilter === 'all' || tradeFilter === 'painting') && (
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Painting Labour</Text>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Days Worked</Text>
                <Text style={styles.kvValue}>{paintingSummary.daysWorked} Days</Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Total Worker-Shifts</Text>
                <Text style={styles.kvValue}>{paintingSummary.totalPainterShifts}</Text>
              </View>
              {paintingSummary.avgRate > 0 && (
                <View style={styles.kvRow}>
                  <Text style={styles.kvLabel}>Latest Daily Wage</Text>
                  <Text style={styles.kvValue}>{formatCurrency(paintingSummary.avgRate)}</Text>
                </View>
              )}
              <View style={[styles.kvRow, styles.kvTotalRow]}>
                <Text style={styles.kvTotalLabel}>Total Painting Cost</Text>
                <Text style={styles.kvTotalValue}>{formatCurrency(paintingSummary.totalCost)}</Text>
              </View>
            </View>
          )}

          {/* Other Trades Summary */}
          {(tradeFilter === 'all' || ['electrical', 'plumbing', 'carpenter', 'others'].includes(tradeFilter)) && (
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Other Trades (Wage & Lump Sum)</Text>
              <View style={styles.tableHeader}>
                <Text style={[styles.th, { flex: 1.4 }]}>Trade</Text>
                <Text style={[styles.th, { flex: 0.7, textAlign: 'right' }]}>Persons</Text>
                <Text style={[styles.th, { flex: 0.8, textAlign: 'right' }]}>Days</Text>
                <Text style={[styles.th, { flex: 1.1, textAlign: 'right' }]}>Amount</Text>
              </View>
              {otherTradesSummary
                .filter((t) => tradeFilter === 'all' || t.key === tradeFilter)
                .map((t) => (
                  <View key={t.key} style={styles.tableRow}>
                    <View style={{ flex: 1.4 }}>
                      <Text style={styles.tdBold}>{t.label}</Text>
                      <Text style={styles.tdSub}>{t.isLumpSum ? `Lump Sum • Shift ${t.shiftLabel}` : 'Wage Rate'}</Text>
                    </View>
                    <Text style={[styles.td, { flex: 0.7, textAlign: 'right' }]}>{t.persons}</Text>
                    <Text style={[styles.td, { flex: 0.8, textAlign: 'right' }]}>{t.labourDays}</Text>
                    <Text style={[styles.tdBold, { flex: 1.1, textAlign: 'right' }]}>{formatCurrency(t.amount)}</Text>
                  </View>
                ))}
            </View>
          )}

          {/* Grand Total */}
          <View style={styles.grandTotalCard}>
            <View>
              <Text style={styles.grandTotalLabel}>Total Weekly Labour Cost</Text>
              <Text style={styles.grandTotalNote}>Calculated salary — not marked paid automatically</Text>
            </View>
            <Text style={styles.grandTotalValue}>{formatCurrency(grandTotalCost)}</Text>
          </View>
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
  weekBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    height: 42,
    paddingHorizontal: 4,
  },
  weekArrow: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  weekText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  filterRow: {
    gap: 8,
  },
  filterChipTouch: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  filterChipActive: {
    backgroundColor: Colors.light.brand,
    borderColor: Colors.light.brand,
  },
  filterChipText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  filterChipTextActive: {
    color: Colors.light.onPrimary,
  },
  scroll: { flex: 1 },
  scrollContent: {
    padding: Spacing.md,
    gap: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  holidayCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.light.surface,
    padding: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  holidayLabel: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  holidayDays: {
    gap: 6,
  },
  holidayChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surfaceMuted,
  },
  holidayChipActive: {
    backgroundColor: Colors.light.accentBg,
    borderWidth: 1,
    borderColor: Colors.light.accent,
  },
  holidayChipText: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  holidayChipTextActive: {
    color: Colors.light.accentInk,
    fontWeight: '700',
  },
  sectionCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    gap: 8,
  },
  sectionTitle: {
    ...Typography.cardTitle,
    color: Colors.light.brand,
    marginBottom: 4,
  },
  table: {
    minWidth: 340,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: Colors.light.brandBg,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: Radius.sm,
  },
  th: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  colDay: { width: 96 },
  colNum: { width: 52, textAlign: 'right' },
  colCost: { width: 88, textAlign: 'right' },
  td: {
    ...Typography.caption,
    color: Colors.light.text,
  },
  tdBold: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  tdSub: {
    fontSize: 10,
    color: Colors.light.textSecondary,
  },
  holidayCell: {
    flex: 1,
    textAlign: 'center',
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontStyle: 'italic',
  },
  masonryTotals: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
  masonryTotalItem: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
  },
  bold: {
    fontWeight: '700',
    color: Colors.light.text,
  },
  boldBrand: {
    fontWeight: '700',
    color: Colors.light.brand,
  },
  kvRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  kvLabel: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
  },
  kvValue: {
    ...Typography.secondary,
    fontWeight: '600',
    color: Colors.light.text,
  },
  kvTotalRow: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingTop: 8,
    marginTop: 4,
  },
  kvTotalLabel: {
    ...Typography.cardTitle,
    fontSize: 14,
    color: Colors.light.text,
  },
  kvTotalValue: {
    ...Typography.cardTitle,
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  grandTotalCard: {
    backgroundColor: Colors.light.brand,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  grandTotalLabel: {
    ...Typography.cardTitle,
    color: Colors.light.onPrimary,
  },
  grandTotalNote: {
    ...Typography.caption,
    fontSize: 11,
    color: Colors.light.primaryBg,
    marginTop: 2,
  },
  grandTotalValue: {
    ...Typography.sectionTitle,
    fontSize: 20,
    fontWeight: '700',
    color: Colors.light.onPrimary,
  },
  exportBar: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    backgroundColor: Colors.light.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
});
