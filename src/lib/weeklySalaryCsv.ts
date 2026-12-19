import { roundCurrency, sumCurrency } from '@/lib/finance';
import {
  computeMasonryWeeklySummary,
  computeOtherTradesWeeklySummary,
  computePaintingWeeklySummary,
} from './weeklySalaryWorkGroups';
import type {
  DailyCategoryBreakdownItem,
  TradeFilter,
  WorkGroupDeductionSummary,
  WorkGroupSummaryItem,
} from './weeklySalaryTypes';

export interface WeeklySalaryReportDayExportRow {
  ymd: string;
  dayFullName: string;
  dateLabel: string;
  wages: number;
  hasAttendance: boolean;
  isFuture: boolean;
  categories: DailyCategoryBreakdownItem[];
}

export function buildWeeklySalaryCsvRows(params: {
  siteName: string;
  fromDate: string;
  toDate: string;
  masonryRows: ReturnType<typeof computeMasonryWeeklySummary>;
  paintingSummary: ReturnType<typeof computePaintingWeeklySummary>;
  otherTradesSummary: ReturnType<typeof computeOtherTradesWeeklySummary>;
  customWorksSummary?: WorkGroupSummaryItem[];
  grandTotalCost: number;
  advancesDeducted?: number;
  netSalary?: number;
  tradeFilter?: TradeFilter;
}): { headers: string[]; rows: (string | number)[][] } {
  const {
    siteName,
    fromDate,
    toDate,
    masonryRows,
    paintingSummary,
    otherTradesSummary,
    customWorksSummary = [],
    advancesDeducted = 0,
    netSalary,
    tradeFilter = 'all',
  } = params;
  const headers = [
    'Section',
    'Day / Trade',
    'Date / Shift',
    'Mason / Persons',
    'Male Helper / Days',
    'Female Helper',
    'Cost (INR)',
  ];
  const rows: (string | number)[][] = [];
  const rowTotals: number[] = [];

  if (tradeFilter === 'all' || tradeFilter === 'masonry') {
    for (const r of masonryRows.rows) {
      rows.push([
        'Masonry',
        r.dayName,
        r.displayDate,
        r.masonCount,
        r.maleCount,
        r.femaleCount,
        r.cost,
      ]);
      rowTotals.push(r.cost);
    }
  }

  if (tradeFilter === 'all' || tradeFilter === 'painting') {
    rows.push([
      'Painting',
      'Painters',
      `${paintingSummary.daysWorked} days`,
      paintingSummary.totalPersons,
      paintingSummary.totalPainterShifts,
      0,
      paintingSummary.totalCost,
    ]);
    rowTotals.push(paintingSummary.totalCost);
  }

  const filteredOthers =
    tradeFilter === 'all'
      ? otherTradesSummary
      : otherTradesSummary.filter((t) => t.key === tradeFilter);

  for (const t of filteredOthers) {
    rows.push([
      t.isLumpSum ? 'Fixed Amount' : 'Trade',
      t.label,
      t.shiftLabel,
      t.persons,
      t.labourDays,
      0,
      t.amount,
    ]);
    rowTotals.push(t.amount);
  }

  const filteredCustom =
    tradeFilter === 'all'
      ? customWorksSummary
      : customWorksSummary.filter((c) => c.key === tradeFilter);

  for (const c of filteredCustom) {
    rows.push([
      'Custom Work',
      c.label,
      `${c.shifts} shifts`,
      c.persons,
      c.daysWorked,
      0,
      c.amount,
    ]);
    rowTotals.push(c.amount);
  }

  const reconciledTotal = sumCurrency(rowTotals);
  rows.push(['GROSS TOTAL', siteName, `${fromDate} to ${toDate}`, '', '', '', reconciledTotal]);
  if (advancesDeducted > 0 || netSalary !== undefined) {
    rows.push(['ADVANCES DEDUCTED', siteName, `${fromDate} to ${toDate}`, '', '', '', advancesDeducted]);
    rows.push(['NET SALARY', siteName, `${fromDate} to ${toDate}`, '', '', '', netSalary ?? Math.max(0, roundCurrency(reconciledTotal - advancesDeducted))]);
  }
  return { headers, rows };
}

export function buildWeeklySalaryReportCsvRows(params: {
  siteName: string;
  siteLocation?: string | null;
  weekLabel: string;
  fromDate: string;
  toDate: string;
  workFilterLabel: string;
  days: WeeklySalaryReportDayExportRow[];
  totalWages: number;
  advancesDeducted: number;
  previouslyPaid?: number;
  excessAdvance: number;
  salaryToPay: number;
  workGroups?: WorkGroupDeductionSummary[];
}): { headers: string[]; rows: (string | number)[][] } {
  const {
    siteName,
    siteLocation,
    weekLabel,
    fromDate,
    toDate,
    workFilterLabel,
    days,
    totalWages,
    advancesDeducted,
    previouslyPaid = 0,
    excessAdvance,
    salaryToPay,
    workGroups = [],
  } = params;

  const headers = [
    'Site',
    'Location',
    'Week',
    'Work Filter',
    'Day',
    'Date',
    'Category',
    'Workers',
    'Shifts',
    'Daily Rate (INR)',
    'Wages (INR)',
  ];

  const rows: (string | number)[][] = [];
  const siteLoc = siteLocation || '';
  const weekRange = `${weekLabel} (${fromDate} to ${toDate})`;

  for (const d of days) {
    if (!d.hasAttendance || d.categories.length === 0) {
      rows.push([
        siteName,
        siteLoc,
        weekRange,
        workFilterLabel,
        d.dayFullName,
        d.ymd,
        d.isFuture ? 'Upcoming' : 'No attendance',
        0,
        0,
        0,
        0,
      ]);
      continue;
    }

    for (const cat of d.categories) {
      rows.push([
        siteName,
        siteLoc,
        weekRange,
        workFilterLabel,
        d.dayFullName,
        d.ymd,
        cat.label,
        cat.count,
        cat.shifts,
        cat.rate,
        cat.wages,
      ]);
    }
  }

  for (const wg of workGroups) {
    rows.push([
      siteName,
      siteLoc,
      weekRange,
      wg.label,
      'WORK GROUP SUMMARY',
      '',
      `Wages: ${wg.grossWages} | Advance: ${wg.advancesDeducted} | Paid: ${wg.previouslyPaid ?? 0}`,
      '',
      '',
      '',
      wg.netSalary,
    ]);
  }

  rows.push([siteName, siteLoc, weekRange, workFilterLabel, 'TOTAL WAGES', '', '', '', '', '', totalWages]);
  rows.push([siteName, siteLoc, weekRange, workFilterLabel, 'ADVANCE GIVEN', '', '', '', '', '', advancesDeducted]);
  if (previouslyPaid > 0) {
    rows.push([siteName, siteLoc, weekRange, workFilterLabel, 'RECORDED SALARY PAYMENTS', '', '', '', '', '', previouslyPaid]);
  }
  if (excessAdvance > 0) {
    rows.push([siteName, siteLoc, weekRange, workFilterLabel, 'CARRY-FORWARD ADVANCE', '', '', '', '', '', excessAdvance]);
  }
  rows.push([siteName, siteLoc, weekRange, workFilterLabel, 'SALARY TO PAY', '', '', '', '', '', salaryToPay]);

  return { headers, rows };
}
