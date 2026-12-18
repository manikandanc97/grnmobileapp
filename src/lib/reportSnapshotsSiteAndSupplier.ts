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
  buildSupplierAccountsReportPdfHtml,
  prepareSupplierAccountsReportData,
  type SupplierAccountsReportOptions,
} from '@/lib/supplierAccountsReport';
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
  textCell,
} from './reportSnapshotTypes';

export function createSiteAccountsReportSnapshot(
  options: SiteAccountsReportOptions & { format: ReportFormat },
): CanonicalReportSnapshot {
  assertExportRowLimit(options.format, options.entries.length);
  const reportData = prepareSiteAccountsReportData(options);
  const scope = reportData.scopeLabel === 'Filtered Results' ? 'filtered' : 'full';
  const filenameBase = buildSiteAccountsExportFilename(
    reportData.siteName,
    scope,
    reportData.dateRangeLabel,
  );
  let cachedPdfHtml: string | null =
    options.format === 'pdf' ? buildSiteAccountsReportPdfHtml(reportData) : null;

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
    const salaryMeta = salaryDisplay
      ? [salaryDisplay.workGroupsLabel, salaryDisplay.salaryPeriodLabel].filter(Boolean).join(' · ')
      : '';
    const desc = salaryDisplay
      ? [salaryDisplay.title, salaryMeta].filter(Boolean).join(' — ')
      : item.entryKind === 'labour_wages' && item.labourMeta && item.labourMeta.workersCount > 0
        ? `${formatLedgerEntryTitle(item)} (${item.labourMeta.workersCount} worker${item.labourMeta.workersCount === 1 ? '' : 's'})`
        : formatLedgerEntryTitle(item);
    const supplier = salaryDisplay ? '' : item.supplierName ?? '';
    const amountTone =
      presentation.amountTone === 'success'
        ? 'success'
        : presentation.amountTone === 'error'
          ? 'error'
          : undefined;

    return [
      dateCell(item.date),
      textCell(presentation.typeLabel),
      textCell(desc),
      textCell(supplier),
      numberCell(item.quantity),
      textCell(item.unit),
      currencyCell(item.rate),
      currencyCell(item.amount, amountTone),
    ];
  });

  const showBudgetSummary =
    reportData.scopeLabel === 'Full Site Accounts' &&
    reportData.totalBudget !== null &&
    reportData.totalBudget > 0;

  const totalsRows: SpreadsheetCellValue[][] = [
    [
      textCell('TOTAL RECORDS'),
      numberCell(reportData.summary.matchingCount),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('Total Expense'),
      currencyCell(reportData.summary.expensesTotal, 'error'),
    ],
    [
      textCell('Received Amount'),
      currencyCell(reportData.summary.paymentIn, 'success'),
      showBudgetSummary ? textCell('Total Budget') : textCell('', ''),
      showBudgetSummary
        ? currencyCell(reportData.totalBudget, 'brand')
        : textCell('', ''),
      textCell('', ''),
      textCell('', ''),
      textCell('Balance Amount'),
      currencyCell(
        reportData.summary.balance,
        reportData.summary.balance >= 0 ? 'success' : 'error',
      ),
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

  const snapshot: CanonicalReportSnapshot = {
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
    pdfHtml: cachedPdfHtml ?? '',
    spreadsheet: {
      sheetName: 'Site Accounts',
      columns,
      rows,
      totalsRows,
      summaryItems: [
        ...(showBudgetSummary
          ? [
              {
                label: 'Total Budget',
                value: formatCurrency(reportData.totalBudget as number),
                tone: 'brand' as const,
              },
            ]
          : []),
        {
          label: 'Received Amount',
          value: formatCurrency(reportData.summary.paymentIn),
          tone: 'success',
        },
        {
          label: 'Total Expense',
          value: formatCurrency(reportData.summary.expensesTotal),
          tone: 'error',
        },
        {
          label: 'Balance Amount',
          value: formatCurrency(reportData.summary.balance),
          tone: reportData.summary.balance >= 0 ? 'success' : 'error',
        },
      ],
    },
  };
  if (options.format !== 'pdf') {
    Object.defineProperty(snapshot, 'pdfHtml', {
      enumerable: true,
      configurable: true,
      get() {
        if (cachedPdfHtml === null) {
          cachedPdfHtml = buildSiteAccountsReportPdfHtml(reportData);
        }
        return cachedPdfHtml;
      },
    });
  }
  return snapshot;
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
    const amountTone =
      presentation.amountTone === 'success'
        ? 'success'
        : presentation.amountTone === 'error'
          ? 'error'
          : undefined;
    return [
      dateCell(item.date),
      textCell(item.siteName),
      textCell(presentation.typeLabel),
      textCell(formatLedgerEntryTitle(item)),
      numberCell(item.quantity),
      textCell(item.unit),
      currencyCell(item.rate),
      currencyCell(item.amount, amountTone),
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
        {
          label: 'Total Expense',
          value: formatCurrency(reportData.summary.purchaseExpenseTotal),
          tone: 'error',
        },
        ...(roundCurrency(reportData.summary.cashOutTotal) !==
        roundCurrency(reportData.summary.purchaseExpenseTotal)
          ? [
              {
                label: 'Cash Paid Out',
                value: formatCurrency(reportData.summary.cashOutTotal),
                tone: 'brand' as const,
              },
            ]
          : []),
      ],
    },
  };
}
