import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSiteLaborHistory, type SiteLaborDailyRow } from '@/services/siteLabor';
import { getSiteLabourAdvanceExpenses } from '@/services/expenses';
import {
  getSiteSalarySetting,
  getWeeklyLabourSettlements,
} from '@/services/weeklySalary';
import type {
  ExpenseRow,
  WeeklyLabourSettlementRow,
} from '@/types/database';
import {
  WEEKDAY_FULL_NAMES,
  computeWeeklyAdvanceDeductions,
  computeWeeklyWorkBreakdown,
  findCurrentWeekInMonthSystem,
  formatDayDateLabel,
  getDailyCategoryBreakdowns,
  getPresetWeekConfig,
  getWeeklySalaryButtonState,
  getWeeksForMonth,
  type WorkGroupDeductionSummary,
} from '@/lib/weeklySalaryCalculations';
import { formatLocalDateStr } from '@/lib/dateUtils';
import { dataSync } from '@/lib/dataSync';
import { roundCurrency, sumCurrency } from '@/lib/finance';
import { parseAppError } from '@/lib/errorHandler';
import { useWeeklySalarySettings } from '@/hooks/labor/useWeeklySalarySettings';
import { useWeeklySalaryActions } from '@/hooks/labor/useWeeklySalaryActions';

export function useSiteWeeklySalary(params: {
  siteId: string;
  siteName: string;
  siteLocation?: string | null;
  active: boolean;
  cachedLaborHistory?: SiteLaborDailyRow[];
  cachedSettlements?: WeeklyLabourSettlementRow[];
  onCloseExportSheet: () => void;
  onExportAvailabilityChange?: (canExport: boolean) => void;
}) {
  const {
    siteId,
    siteName,
    siteLocation,
    active,
    cachedLaborHistory,
    cachedSettlements,
    onCloseExportSheet,
    onExportAvailabilityChange,
  } = params;

  const mountedRef = useRef(true);
  const hasLoadedOnceRef = useRef(false);

  const initialWeekSelection = useMemo(
    () => findCurrentWeekInMonthSystem(new Date(), getPresetWeekConfig('monday_saturday')),
    [],
  );

  const [selectedYear, setSelectedYear] = useState<number>(initialWeekSelection.year);
  const [selectedMonth, setSelectedMonth] = useState<number>(initialWeekSelection.monthIndex);
  const [selectedWeekNumber, setSelectedWeekNumber] = useState<number>(
    initialWeekSelection.weekNumber,
  );
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const [records, setRecords] = useState<SiteLaborDailyRow[]>(cachedLaborHistory ?? []);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [settlements, setSettlements] = useState<WeeklyLabourSettlementRow[]>(
    cachedSettlements ?? [],
  );
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleConfigApplied = useCallback(
    (target: { year: number; monthIndex: number; weekNumber: number }) => {
      setSelectedYear(target.year);
      setSelectedMonth(target.monthIndex);
      setSelectedWeekNumber(target.weekNumber);
      setExpandedGroups({});
    },
    [],
  );

  const {
    activeConfig,
    salarySettingRef,
    settingLoadedRef,
    settingsSheetOpen,
    setSettingsSheetOpen,
    savingSetting,
    applyInitialSetting,
    handleSaveSettings,
  } = useWeeklySalarySettings({
    siteId,
    mountedRef,
    onConfigApplied: handleConfigApplied,
  });

  const effectiveRecords = useMemo(
    () =>
      hasLoadedOnce
        ? records
        : cachedLaborHistory && cachedLaborHistory.length > 0
          ? cachedLaborHistory
          : records,
    [hasLoadedOnce, cachedLaborHistory, records],
  );
  const effectiveSettlements = useMemo(
    () =>
      hasLoadedOnce
        ? settlements
        : cachedSettlements && cachedSettlements.length > 0
          ? cachedSettlements
          : settlements,
    [hasLoadedOnce, cachedSettlements, settlements],
  );

  const monthWeeks = useMemo(
    () => getWeeksForMonth(selectedYear, selectedMonth, activeConfig),
    [selectedYear, selectedMonth, activeConfig],
  );

  const selectedWeek = useMemo(
    () =>
      monthWeeks.find((w) => w.weekNumber === selectedWeekNumber) ??
      monthWeeks[0] ??
      null,
    [monthWeeks, selectedWeekNumber],
  );

  const weekDates = useMemo(() => selectedWeek?.dates ?? [], [selectedWeek]);
  const fromDate = selectedWeek?.weekStartYmd || '';
  const toDate = selectedWeek?.weekEndYmd || '';

  const loadWeeklyData = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!siteId) return;
      if (!options?.silent) {
        setLoading(true);
      }
      setError(null);

      try {
        const [setting, laborData, advanceExpenses, settlementList] = await Promise.all([
          settingLoadedRef.current ? Promise.resolve(salarySettingRef.current) : getSiteSalarySetting(siteId),
          getSiteLaborHistory(siteId),
          getSiteLabourAdvanceExpenses(siteId),
          getWeeklyLabourSettlements(siteId),
        ]);

        if (!mountedRef.current) return;

        applyInitialSetting(setting);
        setRecords(laborData);
        setExpenses(advanceExpenses);
        setSettlements(settlementList);
        hasLoadedOnceRef.current = true;
        setHasLoadedOnce(true);
      } catch (err) {
        if (mountedRef.current) {
          setError(parseAppError(err, 'Failed to load weekly salary report.').message);
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [siteId, settingLoadedRef, salarySettingRef, applyInitialSetting],
  );

  useEffect(() => {
    if (!active || !siteId) return;
    void loadWeeklyData({ silent: hasLoadedOnceRef.current });
  }, [active, siteId, loadWeeklyData]);

  useEffect(() => {
    if (!active || !siteId) return;
    const handleSync = () => {
      void loadWeeklyData({ silent: true });
    };
    const unsubs = [
      dataSync.subscribe('site_labor', handleSync),
      dataSync.subscribe('expenses', handleSync),
    ];
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [active, siteId, loadWeeklyData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadWeeklyData({ silent: true });
    if (mountedRef.current) setRefreshing(false);
  }, [loadWeeklyData]);

  const shiftMonth = (delta: number) => {
    const nextDate = new Date(selectedYear, selectedMonth + delta, 1);
    const nextYear = nextDate.getFullYear();
    const nextMonth = nextDate.getMonth();
    const nextWeeks = getWeeksForMonth(nextYear, nextMonth, activeConfig);
    setSelectedYear(nextYear);
    setSelectedMonth(nextMonth);
    setSelectedWeekNumber((prev) => Math.min(prev, Math.max(1, nextWeeks.length)));
    setExpandedGroups({});
  };

  const recordByDate = useMemo(() => {
    const map = new Map<string, SiteLaborDailyRow>();
    effectiveRecords.forEach((r) => {
      if (r.site_id === siteId) {
        map.set(r.work_date, r);
      }
    });
    return map;
  }, [effectiveRecords, siteId]);

  const workBreakdown = useMemo(
    () => computeWeeklyWorkBreakdown(weekDates, recordByDate, 0),
    [weekDates, recordByDate],
  );

  const advanceSummary = useMemo(
    () =>
      computeWeeklyAdvanceDeductions({
        siteId,
        weekStart: fromDate,
        weekEnd: toDate,
        expenses,
        priorSettlements: effectiveSettlements,
        workGroups: workBreakdown.workGroups,
        selectedWorkGroup: 'all',
        allSiteRecords: effectiveRecords,
        weekConfig: activeConfig,
      }),
    [
      siteId,
      fromDate,
      toDate,
      expenses,
      effectiveSettlements,
      workBreakdown.workGroups,
      effectiveRecords,
      activeConfig,
    ],
  );

  const visibleWorkGroups = useMemo<WorkGroupDeductionSummary[]>(() => {
    return workBreakdown.workGroups
      .map((wg) => advanceSummary.byWorkGroup[wg.key])
      .filter((item): item is WorkGroupDeductionSummary => {
        if (!item) return false;
        return (
          item.grossWages > 0 ||
          item.advancesDeducted > 0 ||
          item.previouslyPaid > 0 ||
          item.excessAdvance > 0
        );
      });
  }, [workBreakdown.workGroups, advanceSummary.byWorkGroup]);

  const eligibleWorkGroups = useMemo(
    () => visibleWorkGroups.filter((g) => g.netSalary > 0),
    [visibleWorkGroups],
  );

  const payableTotal = useMemo(
    () => roundCurrency(sumCurrency(eligibleWorkGroups.map((g) => g.netSalary))),
    [eligibleWorkGroups],
  );

  const allDailyRows = useMemo(() => {
    const todayYmdForMemo = formatLocalDateStr(new Date());
    return weekDates.map((day) => {
      const rec = recordByDate.get(day.ymd);
      const categories = getDailyCategoryBreakdowns(rec, 'all');
      const wages = roundCurrency(sumCurrency(categories.map((c) => c.wages)));
      return {
        ymd: day.ymd,
        dayFullName: WEEKDAY_FULL_NAMES[day.dayIndex] || day.dayName,
        dateLabel: formatDayDateLabel(day.ymd),
        wages,
        hasAttendance: categories.length > 0,
        isFuture: day.ymd > todayYmdForMemo,
        categories,
      };
    });
  }, [weekDates, recordByDate]);

  useEffect(() => {
    onExportAvailabilityChange?.(!loading && !error && Boolean(fromDate && toDate));
  }, [loading, error, fromDate, toDate, onExportAvailabilityChange]);

  const actions = useWeeklySalaryActions({
    siteId,
    siteName,
    siteLocation,
    fromDate,
    toDate,
    selectedWeekLabel: selectedWeek?.label || 'Week',
    activeConfig,
    workBreakdown,
    advanceSummary,
    visibleWorkGroups,
    eligibleWorkGroups,
    payableTotal,
    allDailyRows,
    loadWeeklyData,
    onCloseExportSheet,
    mountedRef,
  });

  const salaryButtonState = useMemo(
    () =>
      getWeeklySalaryButtonState({
        grossWages: advanceSummary.grossWages,
        advancesDeducted: advanceSummary.advancesDeducted,
        previouslyPaid: advanceSummary.previouslyPaid,
        payableTotal,
        hasEligibleWorkGroups: eligibleWorkGroups.length > 0,
        paying: actions.paying,
      }),
    [
      advanceSummary.grossWages,
      advanceSummary.advancesDeducted,
      advanceSummary.previouslyPaid,
      payableTotal,
      eligibleWorkGroups.length,
      actions.paying,
    ],
  );

  const toggleGroupExpanded = (key: string) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return {
    activeConfig,
    selectedYear,
    selectedMonth,
    selectedWeekNumber,
    setSelectedWeekNumber,
    expandedGroups,
    setExpandedGroups,
    toggleGroupExpanded,
    settingsSheetOpen,
    setSettingsSheetOpen,
    savingSetting,
    handleSaveSettings,
    monthWeeks,
    selectedWeek,
    weekDates,
    fromDate,
    toDate,
    hasLoadedOnce,
    loading,
    refreshing,
    error,
    exporting: actions.exporting,
    confirmSheetOpen: actions.confirmSheetOpen,
    setConfirmSheetOpen: actions.setConfirmSheetOpen,
    paying: actions.paying,
    loadWeeklyData,
    onRefresh,
    shiftMonth,
    recordByDate,
    advanceSummary,
    visibleWorkGroups,
    eligibleWorkGroups,
    payableTotal,
    salaryButtonState,
    handleOpenConfirmSheet: actions.handleOpenConfirmSheet,
    handleConfirmPayment: actions.handleConfirmPayment,
    handleExport: actions.handleExport,
  };
}
