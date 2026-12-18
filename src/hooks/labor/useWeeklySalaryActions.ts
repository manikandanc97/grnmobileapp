import { useCallback, useRef, useState } from 'react';
import { router } from 'expo-router';
import { recordWeeklyLabourSettlement } from '@/services/weeklySalary';
import { generateUUID } from '@/services/offlineQueue';
import type { SalaryWeekPreset } from '@/types/database';
import type {
  AdvanceDeductionSummary,
  DailyWageBreakdownItem,
  WeeklySalaryReportDayExportRow,
  WorkGroupDeductionSummary,
  WorkGroupSummaryItem,
} from '@/lib/weeklySalaryCalculations';
import type { WeeklySalaryExportFormat } from '@/components/labor/WeeklySalaryExportSheet';
import { createWeeklySalaryReportSnapshot } from '@/lib/reportExport';
import { registerReportSnapshot } from '@/lib/reportPreviewStore';
import { safePush } from '@/lib/navigationHistory';
import { getTodayLocalDateStr } from '@/lib/dateUtils';
import { formatCurrency, roundCurrency, sumCurrency } from '@/lib/finance';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';

interface UseWeeklySalaryActionsParams {
  siteId: string;
  siteName: string;
  siteLocation?: string | null;
  fromDate: string;
  toDate: string;
  selectedWeekLabel: string;
  activeConfig: {
    weekPreset: SalaryWeekPreset;
    startWeekday: number;
    endWeekday: number;
  };
  workBreakdown: {
    workGroups: WorkGroupSummaryItem[];
    dailyBreakdown: DailyWageBreakdownItem[];
  };
  advanceSummary: AdvanceDeductionSummary;
  visibleWorkGroups: WorkGroupDeductionSummary[];
  eligibleWorkGroups: WorkGroupDeductionSummary[];
  payableTotal: number;
  allDailyRows: WeeklySalaryReportDayExportRow[];
  loadWeeklyData: (options?: { silent?: boolean }) => Promise<void>;
  onCloseExportSheet: () => void;
  mountedRef: { current: boolean };
  canAuthorizePayment?: boolean;
}

export function useWeeklySalaryActions({
  siteId,
  siteName,
  siteLocation,
  fromDate,
  toDate,
  selectedWeekLabel,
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
  canAuthorizePayment = true,
}: UseWeeklySalaryActionsParams) {
  const exportingRef = useRef(false);
  const payingRef = useRef(false);

  const [exporting, setExporting] = useState(false);
  const [confirmSheetOpen, setConfirmSheetOpen] = useState(false);
  const [confirmIdempotencyKey, setConfirmIdempotencyKey] = useState<string>('');
  const [paying, setPaying] = useState(false);

  const handleOpenConfirmSheet = useCallback(() => {
    if (!canAuthorizePayment || eligibleWorkGroups.length === 0 || payableTotal <= 0 || paying) return;
    setConfirmIdempotencyKey(`wls_${generateUUID()}`);
    setConfirmSheetOpen(true);
  }, [canAuthorizePayment, eligibleWorkGroups.length, payableTotal, paying]);

  const handleConfirmPayment = useCallback(async () => {
    if (
      !canAuthorizePayment ||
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
    canAuthorizePayment,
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
    mountedRef,
  ]);

  const handleExport = async (format: WeeklySalaryExportFormat) => {
    if (exportingRef.current || exporting || !siteId || !fromDate || !toDate) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const snapshot = createWeeklySalaryReportSnapshot({
        format,
        siteName,
        siteLocation,
        weekLabel: selectedWeekLabel || 'Week',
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

  return {
    exporting,
    confirmSheetOpen,
    setConfirmSheetOpen,
    paying,
    handleOpenConfirmSheet,
    handleConfirmPayment,
    handleExport,
  };
}
