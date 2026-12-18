import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router } from 'expo-router';
import { getSiteLaborHistory, type SiteLaborDailyRow } from '@/services/siteLabor';
import { getSiteLabourAdvanceExpenses } from '@/services/expenses';
import {
  getSiteSalarySetting,
  getWeeklyLabourSettlements,
  recordWeeklyLabourSettlement,
  saveSiteSalarySetting,
} from '@/services/weeklySalary';
import { generateUUID } from '@/services/offlineQueue';
import type {
  ExpenseRow,
  SalaryWeekPreset,
  SiteSalarySettingRow,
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
import type { WeeklySalaryExportFormat } from '@/components/labor/WeeklySalaryExportSheet';
import { formatLocalDateStr, getTodayLocalDateStr } from '@/lib/dateUtils';
import { dataSync } from '@/lib/dataSync';
import { formatCurrency, roundCurrency, sumCurrency } from '@/lib/finance';
import { safePush } from '@/lib/navigationHistory';
import { createWeeklySalaryReportSnapshot } from '@/lib/reportExport';
import { registerReportSnapshot } from '@/lib/reportPreviewStore';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';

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
  const exportingRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);
  const payingRef = useRef(false);

  const [salarySetting, setSalarySetting] = useState<SiteSalarySettingRow | null>(null);
  const salarySettingRef = useRef<SiteSalarySettingRow | null>(null);
  const settingLoadedRef = useRef(false);
  const [settingsSheetOpen, setSettingsSheetOpen] = useState(false);
  const [savingSetting, setSavingSetting] = useState(false);

  const activeConfig = useMemo(
    () =>
      salarySetting
        ? {
            weekPreset: salarySetting.week_preset,
            startWeekday: salarySetting.start_weekday,
            endWeekday: salarySetting.end_weekday,
          }
        : getPresetWeekConfig('monday_saturday'),
    [salarySetting],
  );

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
  const [exporting, setExporting] = useState(false);
  const [confirmSheetOpen, setConfirmSheetOpen] = useState(false);
  const [confirmIdempotencyKey, setConfirmIdempotencyKey] = useState<string>('');
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

        if (!settingLoadedRef.current) {
          salarySettingRef.current = setting;
          settingLoadedRef.current = true;
          setSalarySetting(setting);
          const nextConfig = setting
            ? {
                weekPreset: setting.week_preset,
                startWeekday: setting.start_weekday,
                endWeekday: setting.end_weekday,
              }
            : getPresetWeekConfig('monday_saturday');
          const currentTarget = findCurrentWeekInMonthSystem(new Date(), nextConfig);
          setSelectedYear(currentTarget.year);
          setSelectedMonth(currentTarget.monthIndex);
          setSelectedWeekNumber(currentTarget.weekNumber);
        }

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
    [siteId],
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

  const handleSaveSettings = async (next: {
    weekPreset: SalaryWeekPreset;
    startWeekday: number;
    endWeekday: number;
  }) => {
    if (!siteId || savingSetting) return;
    setSavingSetting(true);
    try {
      const saved = await saveSiteSalarySetting({
        siteId,
        weekPreset: next.weekPreset,
        startWeekday: next.weekPreset === 'custom' ? next.startWeekday : undefined,
        endWeekday: next.weekPreset === 'custom' ? next.endWeekday : undefined,
      });
      if (!mountedRef.current) return;
      salarySettingRef.current = saved;
      settingLoadedRef.current = true;
      setSalarySetting(saved);
      const nextConfig = {
        weekPreset: saved.week_preset,
        startWeekday: saved.start_weekday,
        endWeekday: saved.end_weekday,
      };
      const currentTarget = findCurrentWeekInMonthSystem(new Date(), nextConfig);
      setSelectedYear(currentTarget.year);
      setSelectedMonth(currentTarget.monthIndex);
      setSelectedWeekNumber(currentTarget.weekNumber);
      setExpandedGroups({});
      setSettingsSheetOpen(false);
      toast.success('Settings Updated', 'Weekly salary cycle saved for this site.');
    } catch (err) {
      toast.error(
        'Failed to Save Settings',
        parseAppError(err, 'Could not save salary settings.').message,
      );
    } finally {
      if (mountedRef.current) setSavingSetting(false);
    }
  };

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

  const salaryButtonState = useMemo(
    () =>
      getWeeklySalaryButtonState({
        grossWages: advanceSummary.grossWages,
        advancesDeducted: advanceSummary.advancesDeducted,
        previouslyPaid: advanceSummary.previouslyPaid,
        payableTotal,
        hasEligibleWorkGroups: eligibleWorkGroups.length > 0,
        paying,
      }),
    [
      advanceSummary.grossWages,
      advanceSummary.advancesDeducted,
      advanceSummary.previouslyPaid,
      payableTotal,
      eligibleWorkGroups.length,
      paying,
    ],
  );

  const handleOpenConfirmSheet = useCallback(() => {
    if (eligibleWorkGroups.length === 0 || payableTotal <= 0 || paying) return;
    setConfirmIdempotencyKey(`wls_${generateUUID()}`);
    setConfirmSheetOpen(true);
  }, [eligibleWorkGroups.length, payableTotal, paying]);

  const handleConfirmPayment = useCallback(async () => {
    if (
      payingRef.current ||
      paying ||
      !siteId ||
      !fromDate ||
      !toDate ||
      eligibleWorkGroups.length === 0 ||
      payableTotal <= 0
    ) {
      return;
    }

    payingRef.current = true;
    setPaying(true);

    try {
      const eligibleKeys = new Set(eligibleWorkGroups.map((g) => g.key));
      const workBreakdownPayload = workBreakdown.workGroups
        .filter((wg) => eligibleKeys.has(wg.key))
        .map((wg) => {
          const summaryGroup = advanceSummary.byWorkGroup[wg.key];
          return {
            ...wg,
            grossWages: summaryGroup?.grossWages ?? wg.amount,
            advancesDeducted: summaryGroup?.newAdvancesDeducted ?? 0,
            salaryPayment: summaryGroup?.netSalary ?? 0,
          };
        });

      const batchAdvanceDeductions = eligibleWorkGroups.flatMap(
        (g) => g.newDeductions ?? [],
      );
      const batchGrossWages = roundCurrency(
        sumCurrency(eligibleWorkGroups.map((g) => g.grossWages)),
      );
      const batchAdvancesDeducted = roundCurrency(
        sumCurrency(eligibleWorkGroups.map((g) => g.newAdvancesDeducted ?? 0)),
      );
      const batchExcessAdvance = roundCurrency(
        sumCurrency(eligibleWorkGroups.map((g) => g.excessAdvance)),
      );
      const joinedKeys = eligibleWorkGroups.map((g) => g.key).join(',');
      const workGroupParam =
        joinedKeys.length > 0 && joinedKeys.length <= 80 ? joinedKeys : 'all';

      await recordWeeklyLabourSettlement({
        siteId,
        siteName,
        weekStart: fromDate,
        weekEnd: toDate,
        weekPreset: activeConfig.weekPreset,
        startWeekday: activeConfig.startWeekday,
        endWeekday: activeConfig.endWeekday,
        workGroup: workGroupParam,
        grossWages: batchGrossWages,
        advancesDeducted: batchAdvancesDeducted,
        netPaid: payableTotal,
        excessAdvance: batchExcessAdvance,
        settlementDate: getTodayLocalDateStr(),
        paymentMethod: 'Cash',
        advanceDeductions: batchAdvanceDeductions,
        workBreakdown: workBreakdownPayload,
        dailySnapshot: workBreakdown.dailyBreakdown,
        idempotencyKey: confirmIdempotencyKey || `wls_${generateUUID()}`,
      });

      if (!mountedRef.current) return;
      setConfirmSheetOpen(false);
      await loadWeeklyData({ silent: true });
      if (!mountedRef.current) return;

      const namesLabel = eligibleWorkGroups.map((g) => g.label).join(' & ');
      toast.success(
        'Salary Payment Recorded',
        `${formatCurrency(payableTotal)} recorded for ${namesLabel}.`,
      );
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Payment Failed',
          parseAppError(err, 'Could not record salary payment.').message,
        );
      }
    } finally {
      payingRef.current = false;
      if (mountedRef.current) setPaying(false);
    }
  }, [
    paying,
    siteId,
    siteName,
    fromDate,
    toDate,
    eligibleWorkGroups,
    payableTotal,
    workBreakdown.workGroups,
    workBreakdown.dailyBreakdown,
    advanceSummary.byWorkGroup,
    activeConfig,
    confirmIdempotencyKey,
    loadWeeklyData,
  ]);

  const todayYmdForMemo = formatLocalDateStr(new Date());
  const allDailyRows = useMemo(() => {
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
  }, [weekDates, recordByDate, todayYmdForMemo]);

  useEffect(() => {
    onExportAvailabilityChange?.(!loading && !error && Boolean(fromDate && toDate));
  }, [loading, error, fromDate, toDate, onExportAvailabilityChange]);

  const handleExport = async (format: WeeklySalaryExportFormat) => {
    if (exportingRef.current || exporting || !siteId || !fromDate || !toDate) return;
    exportingRef.current = true;
    setExporting(true);
    const weekLabel = selectedWeek?.label || 'Week';
    try {
      const snapshot = createWeeklySalaryReportSnapshot({
        format,
        siteName,
        siteLocation,
        weekLabel,
        fromDate,
        toDate,
        workFilterLabel: 'All Works',
        days: allDailyRows,
        totalWages: advanceSummary.grossWages,
        advancesDeducted: advanceSummary.advancesDeducted,
        previouslyPaid: advanceSummary.previouslyPaid,
        excessAdvance: advanceSummary.excessAdvance,
        salaryToPay: advanceSummary.netSalary,
        deductions: advanceSummary.deductions,
        workGroups: visibleWorkGroups,
      });
      const snapshotId = registerReportSnapshot(snapshot);
      if (mountedRef.current) {
        onCloseExportSheet();
      }
      safePush(router, {
        pathname: '/reports/preview',
        params: { id: snapshotId },
      });
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Preview Failed',
          parseAppError(err, `Could not prepare ${format.toUpperCase()} preview.`).message,
        );
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) setExporting(false);
    }
  };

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
    exporting,
    confirmSheetOpen,
    setConfirmSheetOpen,
    paying,
    loadWeeklyData,
    onRefresh,
    shiftMonth,
    recordByDate,
    advanceSummary,
    visibleWorkGroups,
    eligibleWorkGroups,
    payableTotal,
    salaryButtonState,
    handleOpenConfirmSheet,
    handleConfirmPayment,
    handleExport,
  };
}
