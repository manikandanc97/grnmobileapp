import { formatDate } from '@/lib/dateUtils';
import { sanitizeExportFilenameBase } from '@/lib/exportUtils';
import { formatCurrency } from '@/lib/finance';
import {
  buildSmartSearchCsv,
  buildSmartSearchPdfHtml,
  formatSearchDateLabel,
  type SmartSearchExportMeta,
  type SmartSearchResult,
} from '@/lib/smartSearch';
import {
  buildWeeklySalaryReportPdfHtml,
  type AdvanceDeductionItem,
  type WeeklySalaryReportDayExportRow,
  type WorkGroupDeductionSummary,
} from '@/lib/weeklySalaryCalculations';
import {
  assertExportRowLimit,
  type CanonicalReportSnapshot,
  currencyCell,
  dateCell,
  nextSnapshotId,
  numberCell,
  type ReportFormat,
  type SpreadsheetCellValue,
  type SpreadsheetColumn,
  type SpreadsheetSummaryItem,
  textCell,
} from './reportSnapshotTypes';

export interface WeeklySalaryReportSnapshotParams {
  format: ReportFormat;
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
  deductions?: AdvanceDeductionItem[];
  workGroups?: WorkGroupDeductionSummary[];
}

export function createWeeklySalaryReportSnapshot(
  params: WeeklySalaryReportSnapshotParams,
): CanonicalReportSnapshot {
  const {
    format,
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

  const generatedAtLabel = formatDate(new Date(), 'dd MMM yyyy, hh:mm a');
  const pdfHtml = buildWeeklySalaryReportPdfHtml({
    ...params,
    generatedAtLabel,
  });
  const filenameBase = sanitizeExportFilenameBase(
    `Weekly_Salary_${siteName}_${fromDate}`,
    'Weekly_Salary_Report',
  );
  const weekRange = `${weekLabel} (${fromDate} to ${toDate})`;

  const columns: SpreadsheetColumn[] = [
    { key: 'day', label: 'Day', width: 13, align: 'left', kind: 'text' },
    { key: 'date', label: 'Date', width: 13, align: 'left', kind: 'date' },
    { key: 'category', label: 'Category', width: 24, align: 'left', kind: 'text' },
    { key: 'workers', label: 'Workers', width: 10, align: 'right', kind: 'number' },
    { key: 'shifts', label: 'Shifts', width: 10, align: 'right', kind: 'number' },
    { key: 'rate', label: 'Daily Rate (INR)', width: 16, align: 'right', kind: 'currency' },
    { key: 'wages', label: 'Wages (INR)', width: 16, align: 'right', kind: 'currency' },
  ];

  const rows: SpreadsheetCellValue[][] = [];
  for (const d of days) {
    if (!d.hasAttendance || d.categories.length === 0) {
      rows.push([
        textCell(d.dayFullName),
        dateCell(d.ymd),
        textCell(d.isFuture ? 'Upcoming' : 'No attendance'),
        numberCell(0),
        numberCell(0),
        currencyCell(0),
        currencyCell(0),
      ]);
      continue;
    }

    for (const cat of d.categories) {
      rows.push([
        textCell(d.dayFullName),
        dateCell(d.ymd),
        textCell(cat.label),
        numberCell(cat.count),
        numberCell(cat.shifts),
        currencyCell(cat.rate),
        currencyCell(cat.wages),
      ]);
    }
  }

  const totalsRows: SpreadsheetCellValue[][] = [];
  for (const wg of workGroups) {
    totalsRows.push([
      textCell('WORK GROUP'),
      textCell(wg.label),
      textCell(
        `Wages: ${formatCurrency(wg.grossWages)} | Adv: ${formatCurrency(wg.advancesDeducted)} | Paid: ${formatCurrency(wg.previouslyPaid ?? 0)}`,
      ),
      textCell('', ''),
      textCell('', ''),
      textCell('Net'),
      currencyCell(wg.netSalary),
    ]);
  }

  totalsRows.push([
    textCell('TOTAL WAGES'),
    textCell('', ''),
    textCell('', ''),
    textCell('', ''),
    textCell('', ''),
    textCell('', ''),
    currencyCell(totalWages),
  ]);
  totalsRows.push([
    textCell('ADVANCE GIVEN'),
    textCell('', ''),
    textCell('', ''),
    textCell('', ''),
    textCell('', ''),
    textCell('', ''),
    currencyCell(advancesDeducted),
  ]);
  if (previouslyPaid > 0) {
    totalsRows.push([
      textCell('RECORDED SALARY PAYMENTS'),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      currencyCell(previouslyPaid),
    ]);
  }
  if (excessAdvance > 0) {
    totalsRows.push([
      textCell('CARRY-FORWARD ADVANCE'),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      currencyCell(excessAdvance),
    ]);
  }
  totalsRows.push([
    textCell('SALARY TO PAY'),
    textCell('', ''),
    textCell('', ''),
    textCell('', ''),
    textCell('', ''),
    textCell('', ''),
    currencyCell(salaryToPay),
  ]);

  const appliedFilters = [`Week: ${weekRange}`, `Work: ${workFilterLabel}`];
  if (siteLocation) {
    appliedFilters.push(`Location: ${siteLocation}`);
  }

  const summaryItems: SpreadsheetSummaryItem[] = [
    { label: 'Total Wages', value: formatCurrency(totalWages) },
    { label: 'Advance Given', value: formatCurrency(advancesDeducted), tone: 'warning' },
  ];
  if (previouslyPaid > 0) {
    summaryItems.push({ label: 'Already Paid', value: formatCurrency(previouslyPaid) });
  }
  summaryItems.push({ label: 'Salary to Pay', value: formatCurrency(salaryToPay), tone: 'brand' });

  return {
    id: nextSnapshotId('weekly_salary'),
    sourceType: 'weekly_salary',
    format,
    reportName: 'Weekly Salary Report',
    siteName,
    subtitle: `${weekRange} · ${workFilterLabel}`,
    appliedFilters,
    recordCount: rows.length,
    filenameBase,
    generatedAtLabel,
    pdfHtml,
    spreadsheet: {
      sheetName: 'Weekly Salary',
      columns,
      rows,
      totalsRows,
      summaryItems,
    },
  };
}

export function createSmartSearchReportSnapshot(params: {
  format: ReportFormat;
  result: SmartSearchResult;
  meta: SmartSearchExportMeta;
}): CanonicalReportSnapshot {
  const { format, result, meta } = params;
  assertExportRowLimit(format, result.entries.length);
  const generatedAtLabel =
    meta.generatedAtLabel ?? formatDate(new Date(), 'dd MMM yyyy, hh:mm a');
  const pdfHtml = buildSmartSearchPdfHtml(result, {
    ...meta,
    generatedAtLabel,
  });
  const { filenameBase } = buildSmartSearchCsv(result, meta);
  const periodLabel = formatSearchDateLabel(meta.dateRange);

  const columns: SpreadsheetColumn[] = [
    { key: 'date', label: 'Date', width: 14, align: 'left', kind: 'date' },
    { key: 'site', label: 'Site', width: 22, align: 'left', kind: 'text' },
    { key: 'description', label: 'Description', width: 32, align: 'left', kind: 'text' },
    { key: 'seller', label: 'Seller', width: 20, align: 'left', kind: 'text' },
    { key: 'quantity', label: 'Qty', width: 10, align: 'right', kind: 'number' },
    { key: 'unit', label: 'Unit', width: 10, align: 'left', kind: 'text' },
    { key: 'rate', label: 'Rate (INR)', width: 14, align: 'right', kind: 'currency' },
    { key: 'amount', label: 'Amount (INR)', width: 16, align: 'right', kind: 'currency' },
  ];

  const rows: SpreadsheetCellValue[][] = result.entries.map((entry) => {
    const isIncoming =
      entry.entryKind === 'payment_in' || entry.entryKind === 'cash_in';
    return [
      dateCell(entry.date),
      textCell(entry.siteName),
      textCell(entry.description),
      textCell(entry.sellerName),
      numberCell(entry.quantity),
      textCell(entry.unit),
      currencyCell(entry.rate),
      currencyCell(entry.amount, isIncoming ? 'success' : 'error'),
    ];
  });

  const totalsRows: SpreadsheetCellValue[][] = [
    [
      textCell('GRAND TOTAL'),
      textCell(meta.siteLabel),
      textCell(
        `${result.matchingCount} ${result.matchingCount === 1 ? 'entry' : 'entries'}`,
      ),
      textCell(periodLabel),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      currencyCell(result.totalAmount),
    ],
  ];

  const appliedFilters: string[] = [
    `Site: ${meta.siteLabel}`,
    `Period: ${periodLabel}`,
  ];
  if (meta.searchQuery.trim()) {
    appliedFilters.push(`Search: "${meta.searchQuery.trim()}"`);
  }

  return {
    id: nextSnapshotId('reports'),
    sourceType: 'reports',
    format,
    reportName: 'GRN Reports',
    siteName: meta.siteLabel,
    subtitle: periodLabel,
    appliedFilters,
    recordCount: result.matchingCount,
    filenameBase,
    generatedAtLabel,
    pdfHtml,
    spreadsheet: {
      sheetName: 'Reports',
      columns,
      rows,
      totalsRows,
      summaryItems: [
        { label: 'Matching Entries', value: String(result.matchingCount) },
        { label: 'Grand Total', value: formatCurrency(result.totalAmount), tone: 'brand' },
      ],
    },
  };
}
