import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  View,
} from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { getWorkGroupIcon } from '@/constants/icons';
import { IconSizes } from '@/constants/theme';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { Button } from '@/components/ui/Button';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Money } from '@/components/ui/Money';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { WeeklySalarySkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';
import { WeeklySalarySettingsSheet } from '@/components/labor/WeeklySalarySettingsSheet';
import {
  WeeklySalaryExportSheet,
  type WeeklySalaryExportFormat,
} from '@/components/labor/WeeklySalaryExportSheet';
import { useTheme } from '@/hooks/use-theme';
import { getSiteLaborHistory, type SiteLaborDailyRow } from '@/services/siteLabor';
import { getExpensesWithCache } from '@/services/expenses';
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
  formatCompactWeekRangeLabel,
  formatDayDateLabel,
  formatMonthYearLabel,
  formatShortDate,
  getDailyCategoryBreakdowns,
  getPresetWeekConfig,
  getWeeklySalaryButtonState,
  getWeeklySummaryDisplayRows,
  getWeeksForMonth,
  getWorkGroupCardDisplayState,
  type TradeFilter,
  type WorkGroupDeductionSummary,
} from '@/lib/weeklySalaryCalculations';
import { formatLocalDateStr, getTodayLocalDateStr } from '@/lib/dateUtils';
import { dataSync } from '@/lib/dataSync';
import { formatCurrency, roundCurrency, sumCurrency } from '@/lib/finance';
import { router } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { createWeeklySalaryReportSnapshot } from '@/lib/reportExport';
import { registerReportSnapshot } from '@/lib/reportPreviewStore';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

interface SiteWeeklySalaryViewProps {
  siteId: string;
  siteName: string;
  siteLocation?: string | null;
  active: boolean;
  cachedLaborHistory?: SiteLaborDailyRow[];
  cachedSettlements?: WeeklyLabourSettlementRow[];
  exportSheetVisible: boolean;
  onCloseExportSheet: () => void;
  onExportAvailabilityChange?: (canExport: boolean) => void;
  summaryHeaderComponent?: React.ReactNode;
  stickyHeaderComponent: React.ReactNode;
}

type WeeklyListRow =
  | { id: '__sticky_controls__'; type: 'sticky-controls' }
  | { id: '__weekly_body__'; type: 'weekly-body' };

const WEEKLY_LIST_ROWS: readonly WeeklyListRow[] = [
  { id: '__sticky_controls__', type: 'sticky-controls' },
  { id: '__weekly_body__', type: 'weekly-body' },
];

function SalarySummaryGrid({
  grossWages,
  advancesDeducted,
  previouslyPaid,
  netSalary,
  excessAdvance,
  className,
}: {
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  netSalary: number;
  excessAdvance: number;
  className?: string;
}) {
  const hasAdvance = advancesDeducted > 0;
  const cardState = getWorkGroupCardDisplayState({
    grossWages,
    advancesDeducted,
    previouslyPaid,
    netSalary,
    excessAdvance,
  });

  const outcomeBgClass =
    cardState.status === 'fully_paid'
      ? 'bg-success-bg/60'
      : cardState.status === 'covered_by_advances'
        ? 'bg-surface-muted'
        : 'bg-primary-bg/60';
  const outcomeLabelClass =
    cardState.status === 'fully_paid'
      ? 'text-success font-semibold'
      : cardState.status === 'covered_by_advances'
        ? 'text-foreground-secondary font-semibold'
        : 'text-primary font-semibold';
  const outcomeAmountClass =
    cardState.status === 'fully_paid'
      ? 'text-success font-bold'
      : 'text-primary font-bold';

  return (
    <View
      className={cn(
        'flex-row items-stretch bg-surface-muted rounded-md border border-border-subtle overflow-hidden',
        className,
      )}
    >
      <View className="flex-1 min-w-0 px-smd py-sm border-r border-border-subtle">
        <Text className="text-label text-foreground-secondary" numberOfLines={1}>
          Total Wages
        </Text>
        <Money
          amount={grossWages}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          className="text-financial-small font-bold text-heading mt-0.5"
        />
      </View>

      {hasAdvance ? (
        <View className="flex-1 min-w-0 px-smd py-sm border-r border-border-subtle items-center">
          <Text className="text-label text-foreground-secondary" numberOfLines={1}>
            Advance Deducted
          </Text>
          <Money
            amount={advancesDeducted}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            className="text-financial-small font-bold text-error mt-0.5"
          />
        </View>
      ) : null}

      <View className={cn('flex-1 min-w-0 px-smd py-sm items-end justify-center', outcomeBgClass)}>
        <Text className={cn('text-label', outcomeLabelClass)} numberOfLines={1}>
          {cardState.outcomeLabel}
        </Text>
        {cardState.outcomeAmount !== null ? (
          <Money
            amount={cardState.outcomeAmount}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            className={cn('text-financial-small mt-0.5', outcomeAmountClass)}
          />
        ) : null}
      </View>
    </View>
  );
}

function renderWorkGroupIcon(key: string, label?: string) {
  const IconComponent = getWorkGroupIcon(label || key);
  return <AppIcon icon={IconComponent} size={IconSizes.sm} tone="brand" />;
}

export function SiteWeeklySalaryView({
  siteId,
  siteName,
  siteLocation,
  active,
  cachedLaborHistory,
  cachedSettlements,
  exportSheetVisible,
  onCloseExportSheet,
  onExportAvailabilityChange,
  summaryHeaderComponent,
  stickyHeaderComponent,
}: SiteWeeklySalaryViewProps) {
  const theme = useTheme();
  const mountedRef = useRef(true);
  const exportingRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);

  const [salarySetting, setSalarySetting] = useState<SiteSalarySettingRow | null>(null);
  const [settingLoaded, setSettingLoaded] = useState(false);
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
  const payingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const effectiveRecords = useMemo(
    () => (hasLoadedOnce ? records : cachedLaborHistory && cachedLaborHistory.length > 0 ? cachedLaborHistory : records),
    [hasLoadedOnce, cachedLaborHistory, records],
  );
  const effectiveSettlements = useMemo(
    () => (hasLoadedOnce ? settlements : cachedSettlements && cachedSettlements.length > 0 ? cachedSettlements : settlements),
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

  const today = new Date();
  const todayYmd = formatLocalDateStr(today);
  const isCurrentMonth =
    selectedYear === today.getFullYear() && selectedMonth === today.getMonth();

  const loadWeeklyData = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!siteId) return;
      if (!options?.silent) {
        setLoading(true);
      }
      setError(null);

      try {
        const [setting, laborData, expensesRes, settlementList] = await Promise.all([
          settingLoaded ? Promise.resolve(salarySetting) : getSiteSalarySetting(siteId),
          getSiteLaborHistory(siteId),
          getExpensesWithCache(siteId),
          getWeeklyLabourSettlements(siteId),
        ]);

        if (!mountedRef.current) return;

        if (!settingLoaded) {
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
          setSettingLoaded(true);
        }

        setRecords(laborData);
        setExpenses(expensesRes.data || []);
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
    [siteId, settingLoaded, salarySetting],
  );

  // Lazy load only when Weekly Salary sub-tab becomes active
  useEffect(() => {
    if (!active || !siteId) return;
    void loadWeeklyData({ silent: hasLoadedOnceRef.current });
  }, [active, siteId, loadWeeklyData]);

  // Refresh silently when attendance or expenses mutate while active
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
        isFuture: day.ymd > todayYmd,
        categories,
      };
    });
  }, [weekDates, recordByDate, todayYmd]);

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

  const renderListHeader = useCallback(() => {
    if (!summaryHeaderComponent) {
      return <View className="h-smd" />;
    }
    return (
      <View collapsable={false} className="px-screen-x pt-smd pb-0">
        {summaryHeaderComponent}
      </View>
    );
  }, [summaryHeaderComponent]);

  const renderWeeklyBody = () => (
    <View className="px-screen-x pt-md">
      {loading && !refreshing && !hasLoadedOnce ? (
        <WeeklySalarySkeleton />
      ) : error ? (
        <View className="bg-surface rounded-card border border-border p-sm">
          <ErrorState
            title="Unable to load weekly salary"
            message={error}
            onRetry={() => void loadWeeklyData()}
          />
        </View>
      ) : (
        <View className="gap-smd">
          {/* Month Navigation + Settings Icon */}
          <View className="flex-row items-center gap-sm">
            <View className="flex-1 flex-row items-center bg-surface rounded-md border border-border min-h-touch-min px-xs">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                hitSlop={6}
                onPress={() => shiftMonth(-1)}
                className="w-10 h-10 items-center justify-center rounded-sm active:opacity-pressed"
              >
                <AppIcon name="prev" size={IconSizes.md} tone="brand" />
              </Pressable>
              <View className="flex-1 flex-row items-center justify-center gap-xs min-w-0 px-xs">
                <Text className="text-secondary font-bold text-heading" numberOfLines={1}>
                  {formatMonthYearLabel(selectedYear, selectedMonth)}
                </Text>
                {isCurrentMonth ? (
                  <View className="bg-brand-bg px-sm py-0.5 rounded-full">
                    <Text className="text-label font-bold text-brand">Current</Text>
                  </View>
                ) : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next month"
                hitSlop={6}
                onPress={() => shiftMonth(1)}
                className="w-10 h-10 items-center justify-center rounded-sm active:opacity-pressed"
              >
                <AppIcon name="next" size={IconSizes.md} tone="brand" />
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Weekly salary settings"
              onPress={() => setSettingsSheetOpen(true)}
              className="w-12 min-h-touch-min rounded-md bg-surface border border-border items-center justify-center active:opacity-pressed shrink-0"
            >
              <AppIcon name="settings" size={IconSizes.md} tone="brand" />
            </Pressable>
          </View>

          {/* Compact Equal-Width Week Selectors */}
          <View className="flex-row items-stretch gap-xs">
            {monthWeeks.map((wk) => {
              const isSelected = wk.weekNumber === selectedWeek?.weekNumber;
              return (
                <Pressable
                  key={wk.weekNumber}
                  accessibilityRole="button"
                  accessibilityLabel={wk.label}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => {
                    setSelectedWeekNumber(wk.weekNumber);
                    setExpandedGroups({});
                  }}
                  className={cn(
                    'flex-1 min-w-0 min-h-touch-min py-xs px-xs rounded-md border items-center justify-center active:opacity-pressed',
                    isSelected
                      ? 'bg-primary border-primary'
                      : 'bg-surface border-border',
                  )}
                >
                  <Text
                    numberOfLines={1}
                    className={cn(
                      'text-label font-medium',
                      isSelected ? 'text-on-primary/80' : 'text-foreground-secondary',
                    )}
                  >
                    Week
                  </Text>
                  <Text
                    numberOfLines={1}
                    className={cn(
                      'text-card-title font-bold leading-tight',
                      isSelected ? 'text-on-primary' : 'text-heading',
                    )}
                  >
                    {wk.weekNumber}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Selected Date Range */}
          {fromDate && toDate ? (
            <View className="flex-row items-center justify-between bg-surface-muted rounded-sm px-smd py-xs border border-border-subtle">
              <View className="flex-row items-center gap-sm">
                <AppIcon name="calendar" size={IconSizes.sm} tone="brand" />
                <Text className="text-caption font-semibold text-heading">
                  {formatShortDate(fromDate)} – {formatShortDate(toDate)}
                </Text>
              </View>
              <View className="flex-row items-center gap-xs">
                <View className="bg-surface px-sm py-0.5 rounded-full border border-border-subtle">
                  <Text className="text-label font-semibold text-foreground-secondary">
                    {weekDates.length} {weekDates.length === 1 ? 'day' : 'days'}
                  </Text>
                </View>
                <HelpInfoButton
                  helpId="salary.weekly_overview"
                  calculation={
                    {
                      heading: 'Weekly Salary Breakdown',
                      formula: 'Salary to Pay = max(0, Total Wages − Advance Deducted − Salary Paid)',
                      rows: [
                        { label: 'Total Wages', value: formatCurrency(advanceSummary.grossWages) },
                        {
                          label: 'Advance Deducted',
                          value: formatCurrency(advanceSummary.advancesDeducted),
                          operator: '−',
                        },
                        {
                          label: 'Salary Paid',
                          value: formatCurrency(advanceSummary.previouslyPaid),
                          operator: '−',
                        },
                        {
                          label: 'Salary to Pay',
                          value: formatCurrency(payableTotal),
                          operator: '=',
                          isResult: true,
                        },
                      ],
                      note:
                        advanceSummary.excessAdvance > 0
                          ? `Remaining Advance carrying forward: ${formatCurrency(advanceSummary.excessAdvance)}`
                          : `Button status: ${salaryButtonState.label}`,
                    } satisfies HelpCalculationData
                  }
                  accessibilityLabel="Help for Weekly Salary calculation"
                />
              </View>
            </View>
          ) : null}

          {/* Work-Group Salary Cards */}
          {visibleWorkGroups.length === 0 ? (
            <Card className="p-0 gap-0 shadow-none">
              <EmptyState
                icon={<AppIcon name="calendar" size={IconSizes.xl} tone="muted" />}
                title="No weekly labour recorded"
                description="No attendance or advances found for the selected week."
              />
            </Card>
          ) : (
            visibleWorkGroups.map((group) => {
              const isExpanded = Boolean(expandedGroups[group.key]);
              const groupFilter = group.key as TradeFilter;

              const groupDailyRows = weekDates.map((day) => {
                const rec = recordByDate.get(day.ymd);
                const categories = getDailyCategoryBreakdowns(rec, groupFilter);
                const wages = roundCurrency(sumCurrency(categories.map((c) => c.wages)));
                return {
                  ymd: day.ymd,
                  dayFullName: WEEKDAY_FULL_NAMES[day.dayIndex] || day.dayName,
                  dateLabel: formatDayDateLabel(day.ymd),
                  wages,
                  categories,
                  isFuture: day.ymd > todayYmd,
                };
              });

              const activeDaysCount = groupDailyRows.filter((d) => d.wages > 0).length;
              const groupCardState = getWorkGroupCardDisplayState(group);

              return (
                <Card key={group.key} className="p-0 gap-0 overflow-hidden shadow-none">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${group.label} salary card`}
                    accessibilityState={{ expanded: isExpanded }}
                    onPress={() => toggleGroupExpanded(group.key)}
                    className="p-card active:opacity-pressed"
                  >
                    <View className="flex-row items-center justify-between gap-sm">
                      <View className="flex-row items-center gap-smd flex-1 min-w-0">
                        <View className="w-9 h-9 rounded-sm bg-primary-bg items-center justify-center shrink-0">
                          {renderWorkGroupIcon(group.key, group.label)}
                        </View>
                        <View className="flex-1 min-w-0">
                          <Text
                            className="text-card-title font-bold text-heading"
                            numberOfLines={1}
                          >
                            {group.label}
                          </Text>
                          <Text className="text-label text-foreground-secondary mt-0.5">
                            {activeDaysCount > 0
                              ? `${activeDaysCount} ${activeDaysCount === 1 ? 'active day' : 'active days'}`
                              : 'No attendance'}
                          </Text>
                        </View>
                      </View>
                      <View className="w-7 h-7 rounded-full bg-surface-muted items-center justify-center shrink-0">
                        <AppIcon
                          name={isExpanded ? 'collapse' : 'expand'}
                          size={IconSizes.sm}
                          tone="secondary"
                        />
                      </View>
                    </View>

                    <SalarySummaryGrid
                      grossWages={group.grossWages}
                      advancesDeducted={group.advancesDeducted}
                      previouslyPaid={group.previouslyPaid}
                      netSalary={group.netSalary}
                      excessAdvance={group.excessAdvance}
                      className="mt-smd"
                    />

                    {groupCardState.showPartialPaidRow ? (
                      <View className="mt-sm bg-success-bg/60 rounded-sm px-smd py-xs border border-border-subtle flex-row items-center justify-between">
                        <Text className="text-label font-semibold text-success">
                          Salary Paid
                        </Text>
                        <Money
                          amount={group.previouslyPaid}
                          className="text-label font-bold text-success"
                        />
                      </View>
                    ) : null}

                    {groupCardState.showRemainingAdvanceRow ? (
                      <View className="mt-sm bg-warning-bg rounded-sm px-smd py-xs border border-border-subtle flex-row items-center justify-between">
                        <Text className="text-label font-semibold text-warning">
                          Remaining Advance
                        </Text>
                        <Money
                          amount={group.excessAdvance}
                          className="text-label font-bold text-warning"
                        />
                      </View>
                    ) : null}
                  </Pressable>

                  {isExpanded ? (
                    <View className="border-t border-border bg-surface-muted/40 px-card py-smd gap-sm">
                      {groupDailyRows.map((d) => {
                        const hasWork = d.categories.length > 0;
                        if (!hasWork) {
                          return (
                            <View
                              key={d.ymd}
                              className="bg-surface/70 rounded-sm border border-border-subtle px-smd py-xs flex-row items-center justify-between gap-sm"
                            >
                              <Text
                                className="text-caption font-medium text-muted flex-1 min-w-0"
                                numberOfLines={1}
                              >
                                {d.dayFullName}, {d.dateLabel}
                              </Text>
                              <Text className="text-label text-muted shrink-0">
                                {d.isFuture ? 'Upcoming' : 'No attendance'}
                              </Text>
                            </View>
                          );
                        }

                        return (
                          <View
                            key={d.ymd}
                            className="bg-surface rounded-md border border-border-subtle overflow-hidden"
                          >
                            <View className="bg-primary-bg/50 px-smd py-xs border-b border-border-subtle flex-row items-center justify-between gap-sm">
                              <Text
                                className="text-caption font-bold text-heading flex-1 min-w-0"
                                numberOfLines={1}
                              >
                                {d.dayFullName}, {d.dateLabel}
                              </Text>
                              <Money
                                amount={d.wages}
                                className="text-caption font-bold text-primary shrink-0 text-right"
                              />
                            </View>

                            <View className="px-smd">
                              {d.categories.map((cat, catIdx) => (
                                <View
                                  key={cat.key}
                                  className={cn(
                                    'flex-row items-center justify-between gap-smd py-sm',
                                    catIdx < d.categories.length - 1 &&
                                      'border-b border-border-subtle',
                                  )}
                                >
                                  <View className="flex-1 min-w-0">
                                    <Text
                                      className="text-secondary font-semibold text-foreground"
                                      numberOfLines={1}
                                    >
                                      {cat.label}
                                    </Text>
                                    <Text
                                      className="text-label text-foreground-secondary mt-0.5"
                                      numberOfLines={1}
                                    >
                                      {cat.count} {cat.count === 1 ? 'worker' : 'workers'} ·{' '}
                                      {cat.shifts} {cat.shifts === 1 ? 'shift' : 'shifts'} ·{' '}
                                      {formatCurrency(cat.rate)}
                                    </Text>
                                  </View>
                                  <Money
                                    amount={cat.wages}
                                    className="text-financial-small font-semibold text-heading shrink-0 text-right"
                                  />
                                </View>
                              ))}
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                </Card>
              );
            })
          )}

          {/* Weekly Salary Summary & Combined Salary Action */}
          <Card className="p-card gap-sm bg-surface border-border-strong shadow-none">
            <View className="flex-row items-center justify-between">
              <Text className="text-card-title font-bold text-primary">
                Weekly Salary Summary
              </Text>
            </View>
            <View className="rounded-md bg-surface-muted border border-border-subtle overflow-hidden">
              {getWeeklySummaryDisplayRows(advanceSummary).map((row, idx, arr) => {
                const isLast = idx === arr.length - 1;
                const labelToneClass =
                  row.tone === 'success'
                    ? 'text-success font-semibold'
                    : row.tone === 'warning'
                      ? 'text-warning font-semibold'
                      : row.tone === 'primary'
                        ? 'text-primary font-semibold'
                        : 'text-foreground-secondary';
                const amountToneClass =
                  row.tone === 'error'
                    ? 'text-error font-semibold'
                    : row.tone === 'success'
                      ? 'text-success font-bold'
                      : row.tone === 'warning'
                        ? 'text-warning font-bold'
                        : row.tone === 'primary'
                          ? 'text-primary font-bold'
                          : 'text-heading font-semibold';

                return (
                  <View
                    key={row.key}
                    className={cn(
                      'flex-row items-center justify-between px-md py-sm',
                      !isLast && 'border-b border-border-subtle',
                      row.tone === 'success' && 'bg-success-bg/50',
                      row.tone === 'warning' && 'bg-warning-bg/70',
                      row.tone === 'primary' && 'bg-primary-bg/50',
                    )}
                  >
                    <Text className={cn('text-caption', labelToneClass)}>
                      {row.label}
                    </Text>
                    <Text className={cn('text-financial-small tabular-nums', amountToneClass)}>
                      {row.isNegative
                        ? `-${formatCurrency(row.amount)}`
                        : formatCurrency(row.amount)}
                    </Text>
                  </View>
                );
              })}
            </View>

            {salaryButtonState.status === 'pay_salary' ||
            salaryButtonState.status === 'paying' ? (
              <Button
                testID="weekly-salary-action-button"
                variant="primary"
                fullWidth
                title={salaryButtonState.label}
                loading={salaryButtonState.loading}
                disabled={salaryButtonState.disabled}
                icon={<AppIcon name="salary" size={IconSizes.sm} tone="onPrimary" />}
                onPress={handleOpenConfirmSheet}
              />
            ) : salaryButtonState.status === 'salary_paid' ? (
              <Button
                testID="weekly-salary-action-button"
                variant="outline"
                fullWidth
                title={salaryButtonState.label}
                disabled
                icon={<AppIcon name="success" size={IconSizes.sm} tone="success" />}
                onPress={() => {}}
                className="bg-success-bg border-success/30"
                textClassName="text-success"
              />
            ) : (
              <Button
                testID="weekly-salary-action-button"
                variant="secondary"
                fullWidth
                title={salaryButtonState.label}
                disabled
                onPress={() => {}}
                textClassName="text-foreground-secondary"
              />
            )}
          </Card>
        </View>
      )}
    </View>
  );

  return (
    <View className="flex-1">
      <FlatList
        data={WEEKLY_LIST_ROWS}
        keyExtractor={(row) => row.id}
        renderItem={({ item }) => {
          if (item.type === 'sticky-controls') {
            return (
              <View collapsable={false} className="bg-background z-10">
                {stickyHeaderComponent}
              </View>
            );
          }
          return renderWeeklyBody();
        }}
        ListHeaderComponent={renderListHeader}
        stickyHeaderIndices={[1]}
        removeClippedSubviews={false}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="pb-2xl"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.brand}
            colors={[theme.brand]}
          />
        }
      />

      <WeeklySalarySettingsSheet
        visible={settingsSheetOpen}
        siteName={siteName}
        initialPreset={activeConfig.weekPreset}
        initialStartWeekday={activeConfig.startWeekday}
        initialEndWeekday={activeConfig.endWeekday}
        saving={savingSetting}
        onClose={() => setSettingsSheetOpen(false)}
        onSave={handleSaveSettings}
      />

      <WeeklySalaryExportSheet
        visible={exportSheetVisible}
        siteName={siteName}
        weekRangeLabel={
          selectedWeek && fromDate && toDate
            ? `${selectedWeek.label} (${formatShortDate(fromDate)} – ${formatShortDate(toDate)})`
            : 'Weekly Report'
        }
        workFilterLabel="All Works"
        totalWages={advanceSummary.grossWages}
        advancesDeducted={advanceSummary.advancesDeducted}
        salaryToPay={advanceSummary.netSalary}
        exporting={exporting}
        onClose={onCloseExportSheet}
        onExport={(fmt) => void handleExport(fmt)}
      />

      <BottomSheetModal
        visible={confirmSheetOpen}
        onClose={() => {
          if (!paying) setConfirmSheetOpen(false);
        }}
        title="Confirm Salary Payment"
        subtitle={
          selectedWeek && fromDate && toDate
            ? `${selectedWeek.label} · ${formatCompactWeekRangeLabel(fromDate, toDate)}`
            : undefined
        }
        dismissible={!paying}
        footer={
          <View className="flex-row gap-sm">
            <Button
              title="Cancel"
              variant="secondary"
              disabled={paying}
              onPress={() => setConfirmSheetOpen(false)}
              icon={<AppIcon name="close" size={IconSizes.sm} tone="default" />}
              className="flex-1"
            />
            <Button
              title="Confirm"
              loading={paying}
              disabled={paying || eligibleWorkGroups.length === 0 || payableTotal <= 0}
              onPress={() => void handleConfirmPayment()}
              icon={<AppIcon name="confirm" size={IconSizes.sm} tone="onPrimary" />}
              className="flex-1"
            />
          </View>
        }
      >
        <View className="gap-md">
          <View className="bg-surface-muted rounded-md border border-border-subtle overflow-hidden">
            {eligibleWorkGroups.map((group, idx) => (
              <View
                key={group.key}
                className={cn(
                  'flex-row items-center justify-between gap-sm px-md py-smd',
                  idx < eligibleWorkGroups.length - 1 && 'border-b border-border-subtle',
                )}
              >
                <Text className="text-body font-semibold text-heading flex-1 min-w-0" numberOfLines={1}>
                  {group.label}
                </Text>
                <Money
                  amount={group.netSalary}
                  className="text-financial-small font-bold text-heading shrink-0"
                />
              </View>
            ))}
            <View className="flex-row items-center justify-between gap-sm px-md py-smd bg-primary-bg/70 border-t border-border">
              <Text className="text-card-title font-bold text-primary">
                Total Payment
              </Text>
              <Money
                amount={payableTotal}
                className="text-financial-medium font-bold text-primary"
              />
            </View>
          </View>

          <Text className="text-body font-medium text-foreground-secondary text-center">
            Have you paid this amount?
          </Text>
        </View>
      </BottomSheetModal>
    </View>
  );
}
