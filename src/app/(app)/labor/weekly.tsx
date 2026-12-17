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
  SlidersHorizontal,
  CheckCircle2,
  Lock,
} from 'lucide-react-native';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { WeeklySalarySkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useSites } from '@/hooks/useSites';
import { getSiteLaborHistory, SiteLaborDailyRow } from '@/services/siteLabor';
import { getExpensesWithCache } from '@/services/expenses';
import {
  getSiteSalarySetting,
  saveSiteSalarySetting,
  getWeeklyLabourSettlements,
  recordWeeklyLabourSettlement,
} from '@/services/weeklySalary';
import {
  ExpenseRow,
  SalaryWeekPreset,
  SiteSalarySettingRow,
  WeeklyLabourSettlementRow,
} from '@/types/database';
import { LABOR_TRADES } from '@/lib/laborShifts';
import {
  WEEKDAYS,
  TradeFilter,
  getWeekStartForDate,
  shiftWeekStart,
  formatShortDate,
  formatWeekPresetLabel,
  buildWeekDatesForSetting,
  computeMasonryWeeklySummary,
  computePaintingWeeklySummary,
  computeOtherTradesWeeklySummary,
  computeCustomWorksWeeklySummary,
  computeWeeklyWorkBreakdown,
  computeWeeklyAdvanceDeductions,
  findMatchingSettlement,
  isSiteSalarySettingConfigured,
  buildWeeklySalaryPdfHtml,
  buildWeeklySalaryCsvRows,
} from '@/lib/weeklySalaryCalculations';
import { formatLocalDateStr } from '@/lib/dateUtils';
import { formatCurrency } from '@/lib/finance';
import { exportHtmlAsPdf, exportRowsAsCsv } from '@/lib/exportUtils';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { Colors, Spacing, Typography, Radius } from '@/constants/theme';

const PAYMENT_METHODS = ['Cash', 'Bank Transfer', 'UPI'] as const;

export default function WeeklySalaryScreen() {
  const params = useLocalSearchParams<{ siteId?: string }>();
  const { sites } = useSites();
  const [userSiteSelection, setUserSiteSelection] = useState<{ routeSiteId?: string; siteId: string } | null>(null);
  const userSiteId =
    userSiteSelection && userSiteSelection.routeSiteId === params.siteId ? userSiteSelection.siteId : '';
  const setUserSiteId = useCallback(
    (siteId: string) => setUserSiteSelection({ routeSiteId: params.siteId, siteId }),
    [params.siteId]
  );

  const selectedSiteId = useMemo(() => {
    if (userSiteId) return userSiteId;
    if (params.siteId) return params.siteId;
    const firstActive = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return firstActive?.id || sites[0]?.id || '';
  }, [userSiteId, params.siteId, sites]);

  // Salary week setting (required before calculation)
  const [salarySetting, setSalarySetting] = useState<SiteSalarySettingRow | null>(null);
  const [settingLoaded, setSettingLoaded] = useState(false);
  const [editingSettings, setEditingSettings] = useState(false);
  const [draftPreset, setDraftPreset] = useState<SalaryWeekPreset>('monday_saturday');
  const [draftStartDay, setDraftStartDay] = useState<number>(1);
  const [draftEndDay, setDraftEndDay] = useState<number>(6);
  const [savingSetting, setSavingSetting] = useState(false);

  const [weekStart, setWeekStart] = useState<Date>(() => getWeekStartForDate(new Date(), 1));
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>('all');

  const [records, setRecords] = useState<SiteLaborDailyRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [settlements, setSettlements] = useState<WeeklyLabourSettlementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Payment confirmation state
  const [showPayPanel, setShowPayPanel] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<string>('Cash');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [settling, setSettling] = useState(false);

  const mountedRef = useRef(true);
  const exportingRef = useRef(false);
  const settlingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isConfigured = isSiteSalarySettingConfigured(salarySetting);

  const weekDates = useMemo(() => {
    if (!isConfigured) return [];
    return buildWeekDatesForSetting(
      weekStart,
      salarySetting.start_weekday,
      salarySetting.end_weekday
    );
  }, [isConfigured, salarySetting, weekStart]);

  const fromDate = weekDates[0]?.ymd || '';
  const toDate = weekDates[weekDates.length - 1]?.ymd || '';

  // Load site setting & settlements when site changes
  const loadSiteConfigAndSettlements = useCallback(async () => {
    if (!selectedSiteId) {
      setSalarySetting(null);
      setSettlements([]);
      setSettingLoaded(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setSettingLoaded(false);
    setShowPayPanel(false);
    try {
      const [setting, settlementList] = await Promise.all([
        getSiteSalarySetting(selectedSiteId),
        getWeeklyLabourSettlements(selectedSiteId),
      ]);
      if (!mountedRef.current) return;
      setSalarySetting(setting);
      setSettlements(settlementList);
      if (isSiteSalarySettingConfigured(setting)) {
        setDraftPreset(setting.week_preset);
        setDraftStartDay(setting.start_weekday);
        setDraftEndDay(setting.end_weekday);
        setWeekStart(getWeekStartForDate(new Date(), setting.start_weekday));
        setEditingSettings(false);
      } else {
        setEditingSettings(true);
      }
      setSettingLoaded(true);
    } catch (err) {
      if (mountedRef.current) {
        setError(parseAppError(err, 'Failed to load site salary settings.').message);
        setSettingLoaded(true);
        setLoading(false);
      }
    }
  }, [selectedSiteId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadSiteConfigAndSettlements();
  }, [loadSiteConfigAndSettlements]);

  const fetchWeekData = useCallback(async () => {
    if (!selectedSiteId || !isConfigured || !fromDate || !toDate) {
      setRecords([]);
      if (settingLoaded) setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [laborData, expensesRes, settlementList] = await Promise.all([
        getSiteLaborHistory(selectedSiteId, fromDate, toDate),
        getExpensesWithCache(selectedSiteId),
        getWeeklyLabourSettlements(selectedSiteId),
      ]);
      if (!mountedRef.current) return;
      setRecords(laborData);
      setExpenses(expensesRes.data || []);
      setSettlements(settlementList);
    } catch (err) {
      if (mountedRef.current) {
        setError(parseAppError(err, 'Failed to load weekly labour records.').message);
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [selectedSiteId, isConfigured, fromDate, toDate, settingLoaded]);

  useEffect(() => {
    if (settingLoaded && isConfigured) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void fetchWeekData();
    } else if (settingLoaded && !isConfigured) {
      setLoading(false);
    }
  }, [settingLoaded, isConfigured, fetchWeekData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadSiteConfigAndSettlements();
    await fetchWeekData();
    if (mountedRef.current) setRefreshing(false);
  };

  const handleSaveSetting = async () => {
    if (!selectedSiteId || savingSetting) return;
    setSavingSetting(true);
    try {
      const saved = await saveSiteSalarySetting({
        siteId: selectedSiteId,
        weekPreset: draftPreset,
        startWeekday: draftPreset === 'custom' ? draftStartDay : undefined,
        endWeekday: draftPreset === 'custom' ? draftEndDay : undefined,
      });
      if (!mountedRef.current) return;
      setSalarySetting(saved);
      setWeekStart(getWeekStartForDate(new Date(), saved.start_weekday));
      setEditingSettings(false);
      toast.success('Salary Week Saved', formatWeekPresetLabel({
        weekPreset: saved.week_preset,
        startWeekday: saved.start_weekday,
        endWeekday: saved.end_weekday,
      }));
    } catch (err) {
      toast.error('Failed to Save Setting', parseAppError(err, 'Could not save salary setting.').message);
    } finally {
      if (mountedRef.current) setSavingSetting(false);
    }
  };

  const shiftWeek = (deltaWeeks: number) => {
    setShowPayPanel(false);
    setWeekStart((prev) => shiftWeekStart(prev, deltaWeeks));
  };

  const jumpToCurrentWeek = () => {
    if (!salarySetting) return;
    setShowPayPanel(false);
    setWeekStart(getWeekStartForDate(new Date(), salarySetting.start_weekday));
  };

  const recordByDate = useMemo(() => {
    const map = new Map<string, SiteLaborDailyRow>();
    records.forEach((r) => map.set(r.work_date, r));
    return map;
  }, [records]);

  const holidayDay = useMemo(() => {
    if (!salarySetting) return 0;
    return salarySetting.start_weekday === 1 && salarySetting.end_weekday === 6 ? 0 : 0;
  }, [salarySetting]);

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

  const customWorksSummary = useMemo(
    () => computeCustomWorksWeeklySummary(weekDates, recordByDate),
    [weekDates, recordByDate]
  );

  const workBreakdown = useMemo(
    () => computeWeeklyWorkBreakdown(weekDates, recordByDate, holidayDay),
    [weekDates, recordByDate, holidayDay]
  );

  const advanceSummary = useMemo(
    () =>
      computeWeeklyAdvanceDeductions({
        siteId: selectedSiteId,
        weekEnd: toDate,
        expenses,
        priorSettlements: settlements,
        workGroups: workBreakdown.workGroups,
        selectedWorkGroup: tradeFilter,
      }),
    [selectedSiteId, toDate, expenses, settlements, workBreakdown.workGroups, tradeFilter]
  );

  const activeSettlement = useMemo(() => {
    if (!selectedSiteId || !fromDate || !toDate) return null;
    return findMatchingSettlement(settlements, selectedSiteId, fromDate, toDate, tradeFilter);
  }, [settlements, selectedSiteId, fromDate, toDate, tradeFilter]);

  const grandTotalCost = useMemo(() => {
    if (tradeFilter === 'masonry') return masonryRows.totalMasonryCost;
    if (tradeFilter === 'painting') return paintingSummary.totalCost;
    if (tradeFilter.startsWith('custom:')) {
      return customWorksSummary.find((c) => c.key === tradeFilter)?.amount || 0;
    }
    if (tradeFilter !== 'all') {
      return otherTradesSummary.find((t) => t.key === tradeFilter)?.amount || 0;
    }
    return workBreakdown.totalGrossWages;
  }, [
    tradeFilter,
    masonryRows.totalMasonryCost,
    paintingSummary.totalCost,
    otherTradesSummary,
    customWorksSummary,
    workBreakdown.totalGrossWages,
  ]);

  const filterOptions = useMemo(() => {
    const activeLegacyTrades = otherTradesSummary
      .filter((t) => t.persons > 0 || t.amount > 0)
      .map((t) => ({ key: t.key as TradeFilter, label: t.label }));
    const base: { key: TradeFilter; label: string }[] = [
      { key: 'all', label: 'All Works' },
      ...LABOR_TRADES.map((t) => ({ key: t.key as TradeFilter, label: t.label })),
      ...activeLegacyTrades,
      ...customWorksSummary.map((c) => ({ key: c.key as TradeFilter, label: c.label })),
    ];
    return base;
  }, [otherTradesSummary, customWorksSummary]);

  const siteName = sites.find((s) => s.id === selectedSiteId)?.name || 'Site';

  const handleRecordSettlement = async () => {
    if (!selectedSiteId || !salarySetting || !fromDate || !toDate) return;
    if (settlingRef.current || settling) return;
    settlingRef.current = true;
    setSettling(true);
    try {
      const saved = await recordWeeklyLabourSettlement({
        siteId: selectedSiteId,
        siteName,
        weekStart: fromDate,
        weekEnd: toDate,
        weekPreset: salarySetting.week_preset,
        startWeekday: salarySetting.start_weekday,
        endWeekday: salarySetting.end_weekday,
        workGroup: tradeFilter,
        grossWages: advanceSummary.grossWages,
        advancesDeducted: advanceSummary.advancesDeducted,
        netPaid: advanceSummary.netSalary,
        excessAdvance: advanceSummary.excessAdvance,
        settlementDate: formatLocalDateStr(new Date()),
        paymentMethod,
        notes: paymentNotes,
        advanceDeductions: advanceSummary.deductions,
        workBreakdown: workBreakdown.workGroups.filter((wg) => wg.amount > 0),
        dailySnapshot: workBreakdown.dailyBreakdown,
      });
      if (!mountedRef.current) return;
      setSettlements((prev) => [saved, ...prev.filter((s) => s.id !== saved.id)]);
      setShowPayPanel(false);
      setPaymentNotes('');
      toast.success(
        'Salary Payment Recorded',
        saved.net_paid > 0
          ? `${formatCurrency(saved.net_paid)} recorded in Site Accounts`
          : 'Settled with advance adjustment'
      );
    } catch (err) {
      if (mountedRef.current) {
        toast.error('Settlement Failed', parseAppError(err, 'Could not record salary payment.').message);
      }
    } finally {
      settlingRef.current = false;
      if (mountedRef.current) setSettling(false);
    }
  };

  const handleExportPdf = async () => {
    if (exportingRef.current || exporting || !isConfigured) return;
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
        customWorksSummary,
        grandTotalCost,
        advancesDeducted: activeSettlement ? Number(activeSettlement.advances_deducted) : advanceSummary.advancesDeducted,
        netSalary: activeSettlement ? Number(activeSettlement.net_paid) : advanceSummary.netSalary,
        tradeFilter,
      });
      await exportHtmlAsPdf(html, `Weekly_Salary_${siteName}_${fromDate}`);
    } catch (err) {
      if (mountedRef.current) {
        toast.error('Export Failed', parseAppError(err, 'Could not export PDF').message);
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    if (exportingRef.current || exporting || !isConfigured) return;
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
        customWorksSummary,
        grandTotalCost,
        advancesDeducted: activeSettlement ? Number(activeSettlement.advances_deducted) : advanceSummary.advancesDeducted,
        netSalary: activeSettlement ? Number(activeSettlement.net_paid) : advanceSummary.netSalary,
        tradeFilter,
      });
      await exportRowsAsCsv(headers, rows, `Weekly_Salary_${siteName}_${fromDate}`);
      if (mountedRef.current) {
        toast.success('Excel (CSV) Exported', 'File ready to share');
      }
    } catch (err) {
      if (mountedRef.current) {
        toast.error('Export Failed', parseAppError(err, 'Could not export CSV').message);
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) setExporting(false);
    }
  };

  const isCurrentWeek = useMemo(() => {
    if (!salarySetting || !fromDate) return true;
    const currentStart = formatLocalDateStr(
      getWeekStartForDate(new Date(), salarySetting.start_weekday)
    );
    return fromDate === currentStart;
  }, [salarySetting, fromDate]);

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Weekly Labour Salary"
        subtitle="Site-specific weekly cycle & settlements"
        showBack
        fallback="/(app)/labor"
      />

      <View style={styles.controlsWrap}>
        <SiteSelectorBar
          sites={sites}
          selectedSiteId={selectedSiteId}
          onSelectSite={setUserSiteId}
        />

        {isConfigured && (
          <>
            {/* Active Site Salary Cycle Banner */}
            <View style={styles.settingSummaryBar}>
              <View style={styles.settingSummaryLeft}>
                <SlidersHorizontal size={14} color={Colors.light.brand} />
                <Text style={styles.settingSummaryText}>
                  {formatWeekPresetLabel({
                    weekPreset: salarySetting.week_preset,
                    startWeekday: salarySetting.start_weekday,
                    endWeekday: salarySetting.end_weekday,
                  })}
                </Text>
              </View>
              <Pressable
                onPress={() => setEditingSettings((v) => !v)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Change salary week settings"
              >
                <Text style={styles.settingChangeBtn}>
                  {editingSettings ? 'Close' : 'Change'}
                </Text>
              </Pressable>
            </View>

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
                {!isCurrentWeek && (
                  <Pressable onPress={jumpToCurrentWeek} hitSlop={6} style={styles.todayBadge}>
                    <Text style={styles.todayBadgeText}>Current</Text>
                  </Pressable>
                )}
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

            {/* Work Group Filter */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
            >
              {filterOptions.map((t) => {
                const active = tradeFilter === t.key;
                return (
                  <Pressable
                    key={t.key}
                    onPress={() => {
                      setShowPayPanel(false);
                      setTradeFilter(t.key);
                    }}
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
          </>
        )}
      </View>

      {loading && !refreshing ? (
        <WeeklySalarySkeleton />
      ) : error ? (
        <ErrorState title="Unable to load weekly salary" message={error} onRetry={onRefresh} />
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          {/* Salary Week Settings Card (Required before calculation if not configured) */}
          {(!isConfigured || editingSettings) && (
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>
                {isConfigured ? 'Update Site Salary Week Cycle' : 'Select Site Salary Week Cycle'}
              </Text>
              <Text style={styles.settingHint}>
                {isConfigured
                  ? 'Changes apply to future calculations only. Recorded historical settlements remain unchanged.'
                  : 'Choose this site’s weekly salary period before calculating wages.'}
              </Text>

              <View style={styles.presetList}>
                {(
                  [
                    { key: 'sunday_saturday', label: 'Sunday – Saturday', sub: '7-day cycle (Sun to Sat)' },
                    { key: 'monday_saturday', label: 'Monday – Saturday', sub: '6-day cycle (Mon to Sat)' },
                    { key: 'custom', label: 'Custom Week', sub: 'Recurring custom start & end weekdays' },
                  ] as const
                ).map((opt) => {
                  const selected = draftPreset === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => {
                        setDraftPreset(opt.key);
                        if (opt.key === 'sunday_saturday') {
                          setDraftStartDay(0);
                          setDraftEndDay(6);
                        } else if (opt.key === 'monday_saturday') {
                          setDraftStartDay(1);
                          setDraftEndDay(6);
                        }
                      }}
                      style={[styles.presetOption, selected && styles.presetOptionActive]}
                    >
                      <Text style={[styles.presetTitle, selected && styles.presetTitleActive]}>
                        {opt.label}
                      </Text>
                      <Text style={styles.presetSub}>{opt.sub}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {draftPreset === 'custom' && (
                <View style={styles.customDaysBox}>
                  <Text style={styles.customDayLabel}>Start Weekday</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.holidayDays}>
                    {WEEKDAYS.map((d, idx) => (
                      <Pressable
                        key={`start-${d}`}
                        onPress={() => setDraftStartDay(idx)}
                        style={[styles.holidayChip, draftStartDay === idx && styles.holidayChipActive]}
                      >
                        <Text style={[styles.holidayChipText, draftStartDay === idx && styles.holidayChipTextActive]}>
                          {d}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>

                  <Text style={[styles.customDayLabel, { marginTop: 8 }]}>End Weekday</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.holidayDays}>
                    {WEEKDAYS.map((d, idx) => (
                      <Pressable
                        key={`end-${d}`}
                        onPress={() => setDraftEndDay(idx)}
                        style={[styles.holidayChip, draftEndDay === idx && styles.holidayChipActive]}
                      >
                        <Text style={[styles.holidayChipText, draftEndDay === idx && styles.holidayChipTextActive]}>
                          {d}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
              )}

              <Button
                title={savingSetting ? 'Saving...' : isConfigured ? 'Update Week Setting' : 'Save & Calculate Weekly Salary'}
                onPress={handleSaveSetting}
                disabled={savingSetting}
              />
            </View>
          )}

          {isConfigured && (
            <>
              {/* Daily Breakdown */}
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Daily Attendance Breakdown</Text>
                {workBreakdown.dailyBreakdown.map((day) => (
                  <View key={day.ymd} style={styles.tableRow}>
                    <View style={{ flex: 1.2 }}>
                      <Text style={styles.tdBold}>
                        {day.dayName} • {day.displayDate}
                      </Text>
                      <Text style={styles.tdSub} numberOfLines={2}>
                        {day.workSummary || 'No attendance recorded'}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.tdBold}>{formatCurrency(day.totalCost)}</Text>
                      {day.totalShifts > 0 && (
                        <Text style={styles.tdSub}>
                          {day.totalPersons} workers • {day.totalShifts} shifts
                        </Text>
                      )}
                    </View>
                  </View>
                ))}
              </View>

              {/* Work-Wise Wages (Standard Trades + Custom Works) */}
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Work-Wise Wages</Text>
                {workBreakdown.workGroups
                  .filter((wg) => wg.amount > 0 || wg.persons > 0)
                  .filter((wg) => tradeFilter === 'all' || wg.key === tradeFilter)
                  .map((wg) => (
                    <View key={wg.key} style={styles.kvRow}>
                      <View>
                        <Text style={styles.kvValue}>
                          {wg.label}
                          {wg.kind === 'custom' ? ' (Custom)' : wg.isLumpSum ? ' (Lump Sum)' : ''}
                        </Text>
                        <Text style={styles.tdSub}>
                          {wg.daysWorked} days • {wg.persons} workers • {wg.shifts} shifts
                        </Text>
                      </View>
                      <Text style={styles.kvTotalValue}>{formatCurrency(wg.amount)}</Text>
                    </View>
                  ))}
                {workBreakdown.workGroups.every((wg) => wg.amount === 0 && wg.persons === 0) && (
                  <Text style={styles.tdSub}>No attendance wages recorded for this week.</Text>
                )}
              </View>

              {/* Advances & Net Salary Calculation */}
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Advances & Net Salary</Text>
                <View style={styles.kvRow}>
                  <Text style={styles.kvLabel}>Gross Weekly Wages</Text>
                  <Text style={styles.kvValue}>{formatCurrency(advanceSummary.grossWages)}</Text>
                </View>
                <View style={styles.kvRow}>
                  <Text style={styles.kvLabel}>Applicable Advances Deducted</Text>
                  <Text style={[styles.kvValue, { color: Colors.light.warning }]}>
                    - {formatCurrency(advanceSummary.advancesDeducted)}
                  </Text>
                </View>
                {advanceSummary.excessAdvance > 0 && (
                  <View style={styles.kvRow}>
                    <Text style={styles.kvLabel}>Excess Advance Carried Forward</Text>
                    <Text style={[styles.kvValue, { color: Colors.light.info }]}>
                      {formatCurrency(advanceSummary.excessAdvance)}
                    </Text>
                  </View>
                )}
                <View style={[styles.kvRow, styles.kvTotalRow]}>
                  <Text style={styles.kvTotalLabel}>Net Salary Payable</Text>
                  <Text style={styles.kvTotalValue}>{formatCurrency(advanceSummary.netSalary)}</Text>
                </View>

                {advanceSummary.deductions.length > 0 && (
                  <View style={styles.advanceList}>
                    <Text style={styles.advanceListHeader}>Matched Labour Advances:</Text>
                    {advanceSummary.deductions.map((adv) => (
                      <View key={adv.expenseId} style={styles.advanceItem}>
                        <Text style={styles.tdSub}>
                          {formatShortDate(adv.date)} • {adv.description} ({adv.workGroup})
                        </Text>
                        <Text style={styles.tdBold}>-{formatCurrency(adv.deductedAmount)}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>

              {/* Recorded Settlement Status OR Record Payment Action (No Paid/Unpaid/Pending controls) */}
              {activeSettlement ? (
                <View style={styles.settledCard}>
                  <View style={styles.settledHeader}>
                    <CheckCircle2 size={18} color={Colors.light.success} />
                    <Text style={styles.settledTitle}>Settlement Recorded</Text>
                    <Lock size={14} color={Colors.light.textSecondary} />
                  </View>
                  <Text style={styles.tdSub}>
                    Period: {formatShortDate(activeSettlement.week_start)} to {formatShortDate(activeSettlement.week_end)} ({activeSettlement.work_group})
                  </Text>
                  <View style={styles.kvRow}>
                    <Text style={styles.kvLabel}>Gross Wages</Text>
                    <Text style={styles.kvValue}>{formatCurrency(Number(activeSettlement.gross_wages))}</Text>
                  </View>
                  <View style={styles.kvRow}>
                    <Text style={styles.kvLabel}>Advances Deducted</Text>
                    <Text style={styles.kvValue}>- {formatCurrency(Number(activeSettlement.advances_deducted))}</Text>
                  </View>
                  <View style={[styles.kvRow, styles.kvTotalRow]}>
                    <Text style={styles.kvTotalLabel}>Net Paid ({activeSettlement.payment_method})</Text>
                    <Text style={[styles.kvTotalValue, { color: Colors.light.success }]}>
                      {formatCurrency(Number(activeSettlement.net_paid))}
                    </Text>
                  </View>
                  <Text style={styles.tdSub}>
                    Settled on {formatShortDate(activeSettlement.settlement_date)}
                    {activeSettlement.notes ? ` • ${activeSettlement.notes}` : ''}
                  </Text>
                </View>
              ) : (
                <View style={styles.grandTotalCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.grandTotalLabel}>Net Weekly Salary</Text>
                    <Text style={styles.grandTotalNote}>
                      Gross {formatCurrency(advanceSummary.grossWages)} − Advances {formatCurrency(advanceSummary.advancesDeducted)}
                    </Text>
                  </View>
                  <Text style={styles.grandTotalValue}>{formatCurrency(advanceSummary.netSalary)}</Text>
                </View>
              )}

              {!activeSettlement && (advanceSummary.grossWages > 0 || advanceSummary.advancesDeducted > 0) && (
                <View style={styles.sectionCard}>
                  {!showPayPanel ? (
                    <Button
                      title="Record Salary Payment"
                      onPress={() => setShowPayPanel(true)}
                    />
                  ) : (
                    <View style={{ gap: 10 }}>
                      <Text style={styles.sectionTitle}>Confirm Salary Settlement</Text>
                      <Text style={styles.tdSub}>
                        Records {formatCurrency(advanceSummary.netSalary)} as a labour settlement in Site Accounts and locks this week’s attendance.
                      </Text>
                      <View style={styles.holidayDays}>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.holidayDays}>
                          {PAYMENT_METHODS.map((m) => (
                            <Pressable
                              key={m}
                              onPress={() => setPaymentMethod(m)}
                              style={[styles.holidayChip, paymentMethod === m && styles.holidayChipActive]}
                            >
                              <Text style={[styles.holidayChipText, paymentMethod === m && styles.holidayChipTextActive]}>
                                {m}
                              </Text>
                            </Pressable>
                          ))}
                        </ScrollView>
                      </View>
                      <TextField
                        value={paymentNotes}
                        onChangeText={setPaymentNotes}
                        placeholder="Optional settlement notes"
                      />
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <Button
                          title="Cancel"
                          variant="outline"
                          onPress={() => setShowPayPanel(false)}
                          disabled={settling}
                          style={{ flex: 1 }}
                        />
                        <Button
                          title={settling ? 'Recording...' : 'Confirm & Record'}
                          onPress={handleRecordSettlement}
                          disabled={settling}
                          style={{ flex: 1 }}
                        />
                      </View>
                    </View>
                  )}
                </View>
              )}

              {/* Preserved Historical Settlements */}
              {settlements.length > 0 && (
                <View style={styles.sectionCard}>
                  <Text style={styles.sectionTitle}>Recorded Settlements History</Text>
                  {settlements.slice(0, 10).map((s) => (
                    <View key={s.id} style={styles.tableRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.tdBold}>
                          {formatShortDate(s.week_start)} – {formatShortDate(s.week_end)}
                        </Text>
                        <Text style={styles.tdSub}>
                          {s.work_group === 'all' ? 'All Works' : s.work_group} • {s.payment_method} • Settled {formatShortDate(s.settlement_date)}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[styles.tdBold, { color: Colors.light.success }]}>
                          {formatCurrency(Number(s.net_paid))}
                        </Text>
                        <Text style={styles.tdSub}>
                          Gross {formatCurrency(Number(s.gross_wages))}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </ScrollView>
      )}

      {!loading && !error && isConfigured && (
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
  settingSummaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.brandBg,
    borderRadius: Radius.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  settingSummaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  settingSummaryText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.brand,
  },
  settingChangeBtn: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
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
  todayBadge: {
    backgroundColor: Colors.light.brandBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  todayBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  filterRow: {
    gap: 8,
  },
  filterChipTouch: {
    minHeight: 40,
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
  settingHint: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  presetList: {
    gap: 8,
    marginVertical: 4,
  },
  presetOption: {
    padding: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceMuted,
  },
  presetOptionActive: {
    borderColor: Colors.light.brand,
    backgroundColor: Colors.light.brandBg,
  },
  presetTitle: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
  },
  presetTitleActive: {
    color: Colors.light.brand,
  },
  presetSub: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  customDaysBox: {
    padding: 10,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surfaceMuted,
    gap: 6,
  },
  customDayLabel: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  holidayDays: {
    gap: 6,
  },
  holidayChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  holidayChipActive: {
    backgroundColor: Colors.light.accentBg,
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
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
    gap: 8,
  },
  tdBold: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  tdSub: {
    fontSize: 11,
    color: Colors.light.textSecondary,
  },
  kvRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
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
  advanceList: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
    gap: 4,
  },
  advanceListHeader: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  advanceItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  settledCard: {
    backgroundColor: Colors.light.successBg,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.success,
    gap: 6,
  },
  settledHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  settledTitle: {
    ...Typography.cardTitle,
    color: Colors.light.success,
    flex: 1,
  },
  notesInput: {
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    ...Typography.secondary,
    color: Colors.light.text,
    backgroundColor: Colors.light.surfaceMuted,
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
