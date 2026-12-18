import { formatDate } from '@/lib/dateUtils';
import { sanitizeExportFilenameBase } from '@/lib/exportUtils';
import { formatCurrency, roundCurrency } from '@/lib/finance';
import {
  formatLedgerEntryTitle,
  getLedgerEntryPresentation,
  getWeeklySalaryDisplayMetadata,
} from '@/lib/siteAccountsLedger';
import {
  buildSiteAccountsExportFilename,
  buildSiteAccountsReportPdfHtml,
  prepareSiteAccountsReportData,
  type SiteAccountsReportOptions,
} from '@/lib/siteAccountsReport';
import {
  buildSmartSearchCsv,
  buildSmartSearchPdfHtml,
  formatSearchDateLabel,
  type SmartSearchExportMeta,
  type SmartSearchResult,
} from '@/lib/smartSearch';
import {
  buildSupplierAccountsReportPdfHtml,
  prepareSupplierAccountsReportData,
  type SupplierAccountsReportOptions,
} from '@/lib/supplierAccountsReport';
import {
  buildWeeklySalaryReportPdfHtml,
  type AdvanceDeductionItem,
  type WeeklySalaryReportDayExportRow,
  type WorkGroupDeductionSummary,
} from '@/lib/weeklySalaryCalculations';

export type ReportFormat = 'pdf' | 'xlsx';
export type ReportSourceType =
  | 'site_accounts'
  | 'weekly_salary'
  | 'reports'
  | 'supplier_accounts';

export type SpreadsheetCellKind = 'text' | 'date' | 'number' | 'currency';

export interface SpreadsheetColumn {
  key: string;
  label: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  kind?: SpreadsheetCellKind;
}

export interface SpreadsheetCellValue {
  raw: string | number | null;
  display: string;
  kind?: SpreadsheetCellKind;
}

export interface SpreadsheetSummaryItem {
  label: string;
  value: string;
  tone?: 'default' | 'brand' | 'success' | 'warning' | 'error';
}

export interface SpreadsheetData {
  sheetName: string;
  columns: SpreadsheetColumn[];
  rows: SpreadsheetCellValue[][];
  totalsRows: SpreadsheetCellValue[][];
  summaryItems: SpreadsheetSummaryItem[];
}

export interface CanonicalReportSnapshot {
  id: string;
  sourceType: ReportSourceType;
  format: ReportFormat;
  reportName: string;
  siteName: string | null;
  subtitle: string | null;
  appliedFilters: string[];
  recordCount: number;
  filenameBase: string;
  generatedAtLabel: string;
  pdfHtml: string;
  spreadsheet: SpreadsheetData;
}

let snapshotCounter = 0;

function nextSnapshotId(sourceType: ReportSourceType): string {
  snapshotCounter += 1;
  return `${sourceType}_${Date.now()}_${snapshotCounter}`;
}

function textCell(val: string | null | undefined, fallback = '—'): SpreadsheetCellValue {
  const trimmed = (val ?? '').trim();
  return {
    raw: trimmed,
    display: trimmed || fallback,
    kind: 'text',
  };
}

function dateCell(val: string | null | undefined): SpreadsheetCellValue {
  const trimmed = (val ?? '').trim();
  return {
    raw: trimmed,
    display: trimmed || '—',
    kind: 'date',
  };
}

function numberCell(val: number | null | undefined): SpreadsheetCellValue {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return { raw: null, display: '—', kind: 'number' };
  }
  return {
    raw: val,
    display: String(val),
    kind: 'number',
  };
}

function currencyCell(val: number | null | undefined): SpreadsheetCellValue {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return { raw: null, display: '—', kind: 'currency' };
  }
  const rounded = roundCurrency(val);
  return {
    raw: rounded,
    display: formatCurrency(rounded),
    kind: 'currency',
  };
}

export function createSiteAccountsReportSnapshot(
  options: SiteAccountsReportOptions & { format: ReportFormat },
): CanonicalReportSnapshot {
  const reportData = prepareSiteAccountsReportData(options);
  const scope = reportData.scopeLabel === 'Filtered Results' ? 'filtered' : 'full';
  const filenameBase = buildSiteAccountsExportFilename(
    reportData.siteName,
    scope,
    reportData.dateRangeLabel,
  );
  const pdfHtml = buildSiteAccountsReportPdfHtml(reportData);

  const columns: SpreadsheetColumn[] = [
    { key: 'date', label: 'Date', width: 14, align: 'left', kind: 'date' },
    { key: 'type', label: 'Transaction Type', width: 18, align: 'left', kind: 'text' },
    { key: 'description', label: 'Description', width: 32, align: 'left', kind: 'text' },
    { key: 'supplier', label: 'Supplier', width: 22, align: 'left', kind: 'text' },
    { key: 'quantity', label: 'Qty', width: 10, align: 'right', kind: 'number' },
    { key: 'unit', label: 'Unit', width: 10, align: 'left', kind: 'text' },
    { key: 'rate', label: 'Rate (INR)', width: 14, align: 'right', kind: 'currency' },
    { key: 'amount', label: 'Amount (INR)', width: 16, align: 'right', kind: 'currency' },
  ];

  const rows: SpreadsheetCellValue[][] = reportData.entries.map((item) => {
    const presentation = getLedgerEntryPresentation(item);
    const salaryDisplay =
      item.entryKind === 'labour_settlement'
        ? getWeeklySalaryDisplayMetadata(item)
        : null;
    const desc = salaryDisplay
      ? salaryDisplay.title
      : item.entryKind === 'labour_wages' && item.labourMeta && item.labourMeta.workersCount > 0
        ? `${formatLedgerEntryTitle(item)} (${item.labourMeta.workersCount} worker${item.labourMeta.workersCount === 1 ? '' : 's'})`
        : formatLedgerEntryTitle(item);
    const supplier = salaryDisplay
      ? [salaryDisplay.workGroupsLabel, salaryDisplay.salaryPeriodLabel].filter(Boolean).join(' · ')
      : item.supplierName ?? '';

    return [
      dateCell(item.date),
      textCell(presentation.typeLabel),
      textCell(desc),
      textCell(supplier),
      numberCell(item.quantity),
      textCell(item.unit),
      currencyCell(item.rate),
      currencyCell(item.amount),
    ];
  });

  const totalsRows: SpreadsheetCellValue[][] = [
    [
      textCell('TOTAL RECORDS'),
      numberCell(reportData.summary.matchingCount),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('Total Expense'),
      currencyCell(reportData.summary.expensesTotal),
    ],
    [
      textCell('PAYMENT IN'),
      currencyCell(reportData.summary.paymentIn),
      textCell('PAYMENT OUT'),
      currencyCell(reportData.summary.paymentOut),
      textCell('', ''),
      textCell('', ''),
      textCell('Net Balance'),
      currencyCell(reportData.summary.balance),
    ],
  ];

  for (const unitTotal of reportData.summary.quantityTotalsByUnit) {
    totalsRows.push([
      textCell(`QTY TOTAL (${unitTotal.unit})`),
      numberCell(unitTotal.totalQuantity),
      textCell(unitTotal.unit),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
    ]);
  }

  const appliedFilters: string[] = [`Scope: ${reportData.scopeLabel}`, `Period: ${reportData.dateRangeLabel}`];
  if (reportData.activeFilterSummary) {
    appliedFilters.push(reportData.activeFilterSummary);
  }

  return {
    id: nextSnapshotId('site_accounts'),
    sourceType: 'site_accounts',
    format: options.format,
    reportName: 'Site Accounts Report',
    siteName: reportData.siteName,
    subtitle: `${reportData.scopeLabel} · ${reportData.dateRangeLabel}`,
    appliedFilters,
    recordCount: reportData.entries.length,
    filenameBase,
    generatedAtLabel: reportData.generatedAtLabel,
    pdfHtml,
    spreadsheet: {
      sheetName: 'Site Accounts',
      columns,
      rows,
      totalsRows,
      summaryItems: [
        { label: 'Records', value: String(reportData.summary.matchingCount) },
        { label: 'Expenses', value: formatCurrency(reportData.summary.expensesTotal) },
        { label: 'Payment In', value: formatCurrency(reportData.summary.paymentIn), tone: 'success' },
        { label: 'Payment Out', value: formatCurrency(reportData.summary.paymentOut), tone: 'warning' },
        {
          label: 'Net Balance',
          value: formatCurrency(reportData.summary.balance),
          tone: reportData.summary.balance >= 0 ? 'success' : 'error',
        },
      ],
    },
  };
}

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

  const pdfHtml = buildWeeklySalaryReportPdfHtml(params);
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
    generatedAtLabel: formatDate(new Date(), 'dd MMM yyyy, hh:mm a'),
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
  const pdfHtml = buildSmartSearchPdfHtml(result, meta);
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

  const rows: SpreadsheetCellValue[][] = result.entries.map((entry) => [
    dateCell(entry.date),
    textCell(entry.siteName),
    textCell(entry.description),
    textCell(entry.sellerName),
    numberCell(entry.quantity),
    textCell(entry.unit),
    currencyCell(entry.rate),
    currencyCell(entry.amount),
  ]);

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
    generatedAtLabel: formatDate(new Date(), 'dd MMM yyyy, hh:mm a'),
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

export function createSupplierAccountsReportSnapshot(
  options: SupplierAccountsReportOptions & { format: ReportFormat },
): CanonicalReportSnapshot {
  const reportData = prepareSupplierAccountsReportData(options);
  const pdfHtml = buildSupplierAccountsReportPdfHtml(reportData);
  const filenameBase = sanitizeExportFilenameBase(
    `GRN_Supplier_${reportData.supplierName}_${reportData.dateRangeLabel}`,
    'GRN_Supplier_Report',
  );

  const columns: SpreadsheetColumn[] = [
    { key: 'date', label: 'Date', width: 14, align: 'left', kind: 'date' },
    { key: 'site', label: 'Site', width: 20, align: 'left', kind: 'text' },
    { key: 'type', label: 'Transaction Type', width: 18, align: 'left', kind: 'text' },
    { key: 'description', label: 'Description', width: 30, align: 'left', kind: 'text' },
    { key: 'quantity', label: 'Qty', width: 10, align: 'right', kind: 'number' },
    { key: 'unit', label: 'Unit', width: 10, align: 'left', kind: 'text' },
    { key: 'rate', label: 'Rate (INR)', width: 14, align: 'right', kind: 'currency' },
    { key: 'amount', label: 'Amount (INR)', width: 16, align: 'right', kind: 'currency' },
  ];

  const rows: SpreadsheetCellValue[][] = reportData.entries.map((item) => {
    const presentation = getLedgerEntryPresentation(item);
    return [
      dateCell(item.date),
      textCell(item.siteName),
      textCell(presentation.typeLabel),
      textCell(formatLedgerEntryTitle(item)),
      numberCell(item.quantity),
      textCell(item.unit),
      currencyCell(item.rate),
      currencyCell(item.amount),
    ];
  });

  const totalsRows: SpreadsheetCellValue[][] = [
    [
      textCell('TOTAL RECORDS'),
      numberCell(reportData.summary.matchingCount),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('Purchase / Expense'),
      currencyCell(reportData.summary.purchaseExpenseTotal),
    ],
    [
      textCell('CASH PAID OUT'),
      currencyCell(reportData.summary.cashOutTotal),
      textCell('SITES'),
      numberCell(reportData.summary.siteCount),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
    ],
  ];

  return {
    id: nextSnapshotId('supplier_accounts'),
    sourceType: 'supplier_accounts',
    format: options.format,
    reportName: 'Supplier Accounts Report',
    siteName: reportData.siteLabel,
    subtitle: `${reportData.supplierName} · ${reportData.dateRangeLabel}`,
    appliedFilters: [
      `Supplier: ${reportData.supplierName}`,
      `Scope: ${reportData.scopeLabel}`,
      `Period: ${reportData.dateRangeLabel}`,
    ],
    recordCount: reportData.entries.length,
    filenameBase,
    generatedAtLabel: reportData.generatedAtLabel,
    pdfHtml,
    spreadsheet: {
      sheetName: 'Supplier Accounts',
      columns,
      rows,
      totalsRows,
      summaryItems: [
        { label: 'Records', value: String(reportData.summary.matchingCount) },
        { label: 'Sites', value: String(reportData.summary.siteCount) },
        { label: 'Purchases', value: formatCurrency(reportData.summary.purchaseExpenseTotal) },
        { label: 'Cash Paid Out', value: formatCurrency(reportData.summary.cashOutTotal), tone: 'brand' },
      ],
    },
  };
}
