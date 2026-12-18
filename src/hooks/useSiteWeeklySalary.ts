import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSiteLaborHistory, type SiteLaborDailyRow } from '@/services/siteLabor';
import { getSiteLabourAdvanceExpenses } from '@/services/expenses';
import {
  getSiteSalarySetting,
  getWeeklyLabourSettlements,
} from '@/services/weeklySalary';
import type {
  ExpenseRow,
  SiteSalarySettingRow,
  WeeklyLabourSettlementRow,
} from '@/types/database';
import { useAuth } from '@/providers/AuthProvider';
import { offlineStorage } from '@/services/offlineStorage';
import {
  getWeeklySalarySnapshot,
  setWeeklySalarySnapshot,
} from '@/services/weeklySalaryCache';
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

  const { userId } = useAuth();
  const mountedRef = useRef(true);
  const requestVersionRef = useRef(0);
  const activeScopeRef = useRef(`${userId ?? ''}::${siteId}`);

  const initialWeekSelection = useMemo(
    () => findCurrentWeekInMonthSystem(new Date(), getPresetWeekConfig('monday_saturday')),
    [],
  );

  const initialMemoryHydration = (() => {
    if (!userId || !siteId) return null;
    const settingMem = offlineStorage.getMemory<SiteSalarySettingRow | null>(
      userId,
      `salary_setting_${siteId}`,
    );
    const laborMem = offlineStorage.getMemory<SiteLaborDailyRow[]>(
      userId,
      `labor_history_${siteId}`,
    );
    const advancesMem = offlineStorage.getMemory<ExpenseRow[]>(
      userId,
      `expenses_labour_advances_${siteId}`,
    );
    const settlementsMem = offlineStorage.getMemory<WeeklyLabourSettlementRow[]>(
      userId,
      `weekly_settlements_${siteId}`,
    );

    const cfg = settingMem?.data
      ? {
          weekPreset: settingMem.data.week_preset,
          startWeekday: settingMem.data.start_weekday,
          endWeekday: settingMem.data.end_weekday,
        }
      : getPresetWeekConfig('monday_saturday');
    const targetWeek = findCurrentWeekInMonthSystem(new Date(), cfg);
    const weeks = getWeeksForMonth(targetWeek.year, targetWeek.monthIndex, cfg);
    const wk = weeks.find((w) => w.weekNumber === targetWeek.weekNumber) ?? weeks[0] ?? null;

    const snapshot = wk
      ? getWeeklySalarySnapshot({
          userId,
          siteId,
          weekStart: wk.weekStartYmd,
          weekEnd: wk.weekEndYmd,
          weekPreset: cfg.weekPreset,
          startWeekday: cfg.startWeekday,
          endWeekday: cfg.endWeekday,
        })
      : null;

    if (snapshot) {
      return {
        setting: snapshot.setting,
        records: snapshot.records,
        expenses: snapshot.expenses,
        settlements: snapshot.settlements,
        weekSelection: targetWeek,
      };
    }

    if (
      laborMem?.ownerId === userId &&
      Array.isArray(laborMem.data) &&
      advancesMem?.ownerId === userId &&
      Array.isArray(advancesMem.data) &&
      settlementsMem?.ownerId === userId &&
      Array.isArray(settlementsMem.data)
    ) {
      return {
        setting: settingMem?.ownerId === userId ? (settingMem.data ?? null) : null,
        records: laborMem.data,
        expenses: advancesMem.data,
        settlements: settlementsMem.data,
        weekSelection: targetWeek,
      };
    }

    return null;
  })();

  const hasLoadedOnceRef = useRef(Boolean(initialMemoryHydration));

  const [selectedYear, setSelectedYear] = useState<number>(
    initialMemoryHydration?.weekSelection.year ?? initialWeekSelection.year,
  );
  const [selectedMonth, setSelectedMonth] = useState<number>(
    initialMemoryHydration?.weekSelection.monthIndex ?? initialWeekSelection.monthIndex,
  );
  const [selectedWeekNumber, setSelectedWeekNumber] = useState<number>(
    initialMemoryHydration?.weekSelection.weekNumber ?? initialWeekSelection.weekNumber,
  );
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const [records, setRecords] = useState<SiteLaborDailyRow[]>(
    initialMemoryHydration?.records ?? cachedLaborHistory ?? [],
  );
  const [expenses, setExpenses] = useState<ExpenseRow[]>(initialMemoryHydration?.expenses ?? []);
  const [settlements, setSettlements] = useState<WeeklyLabourSettlementRow[]>(
    initialMemoryHydration?.settlements ?? cachedSettlements ?? [],
  );
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(Boolean(initialMemoryHydration));
  const [hasFreshCalculation, setHasFreshCalculation] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(!initialMemoryHydration);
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

  const fromDateRef = useRef(fromDate);
  const toDateRef = useRef(toDate);
  const activeConfigRef = useRef(activeConfig);
  useEffect(() => {
    fromDateRef.current = fromDate;
    toDateRef.current = toDate;
    activeConfigRef.current = activeConfig;
  }, [fromDate, toDate, activeConfig]);

  useEffect(() => {
    if (initialMemoryHydration?.setting && !settingLoadedRef.current) {
      applyInitialSetting(initialMemoryHydration.setting);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const nextScope = `${userId ?? ''}::${siteId}`;
    if (activeScopeRef.current !== nextScope) {
      activeScopeRef.current = nextScope;
      settingLoadedRef.current = false;
      salarySettingRef.current = null;
      hasLoadedOnceRef.current = false;
      setHasLoadedOnce(false);
      setHasFreshCalculation(false);
      setRecords(cachedLaborHistory ?? []);
      setExpenses([]);
      setSettlements(cachedSettlements ?? []);
      setLoading(true);
      setError(null);
    }
  }, [userId, siteId, cachedLaborHistory, cachedSettlements, settingLoadedRef, salarySettingRef]);

  const loadWeeklyData = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!siteId) return;
      const scopeAtStart = `${userId ?? ''}::${siteId}`;
      const requestVersion = ++requestVersionRef.current;
      if (!options?.silent && !hasLoadedOnceRef.current) {
        setLoading(true);
      }
      setError(null);

      try {
        const [setting, laborData, advanceExpenses, settlementList] = await Promise.all([
          settingLoadedRef.current
            ? Promise.resolve(salarySettingRef.current)
            : getSiteSalarySetting(siteId, userId ?? undefined),
          getSiteLaborHistory(siteId, undefined, undefined, userId ?? undefined),
          getSiteLabourAdvanceExpenses(siteId, userId ?? undefined),
          getWeeklyLabourSettlements(siteId, userId ?? undefined),
        ]);

        if (
          !mountedRef.current ||
          requestVersion !== requestVersionRef.current ||
          activeScopeRef.current !== scopeAtStart
        ) {
          return;
        }

        applyInitialSetting(setting);
        setRecords(laborData);
        setExpenses(advanceExpenses);
        setSettlements(settlementList);
        hasLoadedOnceRef.current = true;
        setHasLoadedOnce(true);
        setHasFreshCalculation(true);

        if (userId && fromDateRef.current && toDateRef.current) {
          const cfg = setting
            ? {
                weekPreset: setting.week_preset,
                startWeekday: setting.start_weekday,
                endWeekday: setting.end_weekday,
              }
            : activeConfigRef.current;
          setWeeklySalarySnapshot({
            userId,
            siteId,
            weekStart: fromDateRef.current,
            weekEnd: toDateRef.current,
            weekPreset: cfg.weekPreset,
            startWeekday: cfg.startWeekday,
            endWeekday: cfg.endWeekday,
            setting,
            records: laborData,
            expenses: advanceExpenses,
            settlements: settlementList,
            cachedAt: new Date().toISOString(),
          });
        }
      } catch (err) {
        if (
          mountedRef.current &&
          requestVersion === requestVersionRef.current &&
          activeScopeRef.current === scopeAtStart
        ) {
          setError(parseAppError(err, 'Failed to load weekly salary report.').message);
        }
      } finally {
        if (
          mountedRef.current &&
          requestVersion === requestVersionRef.current &&
          activeScopeRef.current === scopeAtStart
        ) {
          setLoading(false);
        }
      }
    },
    [siteId, userId, settingLoadedRef, salarySettingRef, applyInitialSetting],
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
    canAuthorizePayment: hasFreshCalculation && !loading,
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
