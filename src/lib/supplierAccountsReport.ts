import { GRN_LOGO_BASE64 } from '@/constants/logoDataUri';
import { formatDate } from '@/lib/dateUtils';
import {
  REPORT_PDF_THEME,
  buildSharedReportPdfHeaderHtml,
  escapeHtml,
  formatReportDateLabel,
  getSharedReportPdfStyles,
  sanitizeExportFilenameBase,
} from '@/lib/exportUtils';
import { formatCurrency, roundCurrency } from '@/lib/finance';
import type { ReportDateRange } from '@/lib/reportsCalculations';
import { computeFilteredLedgerSummary, getLedgerEntryPresentation } from '@/lib/siteAccountsLedger';
import type { SiteAccountsExportFormat, SiteAccountsExportScope } from '@/lib/siteAccountsReport';
import {
  buildSupplierSiteBreakdown,
  filterOwnerScopedSupplierEntries,
  formatSupplierDisplayName,
  normalizeSupplierMatchKey,
  type SupplierAccountSummary,
  type SupplierLedgerEntry,
  type SupplierSiteBreakdown,
} from '@/lib/supplierAccounts';

export type SupplierAccountsExportScope = SiteAccountsExportScope;
export type SupplierAccountsExportFormat = SiteAccountsExportFormat;

export interface SupplierAccountsReportOptions {
  supplierName: string;
  supplierKey?: string;
  scope: SupplierAccountsExportScope;
  siteLabel: string;
  dateRange: ReportDateRange;
  entries: readonly SupplierLedgerEntry[];
  ownerId?: string | null;
  allowedSiteIds?: ReadonlySet<string> | null;
  generatedAt?: Date;
}

export interface SupplierAccountsReportData {
  supplierName: string;
  supplierKey: string;
  scopeLabel: string;
  siteLabel: string;
  dateRangeLabel: string;
  generatedAtLabel: string;
  entries: SupplierLedgerEntry[];
  siteBreakdown: SupplierSiteBreakdown[];
  summary: SupplierAccountSummary;
}

export const SUPPLIER_ACCOUNTS_CSV_HEADERS: string[] = [
  'Date',
  'Site',
  'Transaction Type',
  'Description',
  'Quantity',
  'Unit',
  'Rate',
  'Amount',
  'Purchase / Expense',
  'Cash Paid Out',
];

function formatReportDateRangeLabel(
  scope: SupplierAccountsExportScope,
  dateRange: ReportDateRange,
): string {
  if (scope === 'full' || dateRange.isAllTime) {
    return 'All Dates';
  }
  return `${dateRange.start} to ${dateRange.end}`;
}

export function prepareSupplierAccountsReportData(
  options: SupplierAccountsReportOptions,
): SupplierAccountsReportData {
  const supplierKey = normalizeSupplierMatchKey(options.supplierKey ?? options.supplierName);
  const displayName =
    formatSupplierDisplayName(options.supplierName) ||
    options.entries[0]?.supplierDisplayName ||
    'Supplier';

  const ownerScoped = filterOwnerScopedSupplierEntries({
    entries: options.entries,
    ownerId: options.ownerId,
    allowedSiteIds: options.allowedSiteIds,
    siteNameById: new Map(options.entries.map((e) => [e.siteId, e.siteName])),
  });

  const scopedEntries = supplierKey
    ? ownerScoped.filter((item) => item.supplierKey === supplierKey)
    : ownerScoped;

  const filteredSummary = computeFilteredLedgerSummary(scopedEntries);
  const siteBreakdown = buildSupplierSiteBreakdown(scopedEntries);

  let excludedDuplicateCount = 0;
  for (const item of scopedEntries) {
    if (item.deduplicatedReason) excludedDuplicateCount += 1;
  }

  const summary: SupplierAccountSummary = {
    supplierKey,
    displayName,
    matchingCount: scopedEntries.length,
    siteCount: siteBreakdown.length,
    purchaseExpenseTotal: filteredSummary.expensesTotal,
    cashOutTotal: filteredSummary.paymentOut,
    cashInTotal: filteredSummary.paymentIn,
    quantityTotalsByUnit: filteredSummary.quantityTotalsByUnit,
    excludedDuplicateCount,
  };

  const generatedAt = options.generatedAt ?? new Date();
  const generatedAtLabel = formatDate(generatedAt, 'dd MMM yyyy, hh:mm a');

  return {
    supplierName: displayName,
    supplierKey,
    scopeLabel: options.scope === 'filtered' ? 'Filtered Results' : 'Full Supplier Accounts',
    siteLabel: options.scope === 'full' ? 'All Sites' : options.siteLabel || 'All Sites',
    dateRangeLabel: formatReportDateRangeLabel(options.scope, options.dateRange),
    generatedAtLabel,
    entries: scopedEntries,
    siteBreakdown,
    summary,
  };
}

export function buildSupplierAccountsExportFilename(
  supplierName: string,
  scope: SupplierAccountsExportScope,
  dateRangeLabel: string,
): string {
  const supplierPart = sanitizeExportFilenameBase(supplierName, 'Supplier');
  const scopePart = scope === 'filtered' ? 'Filtered' : 'Full';
  const datePart = sanitizeExportFilenameBase(dateRangeLabel, 'All_Dates');
  return sanitizeExportFilenameBase(
    `GRN_Supplier_Accounts_${supplierPart}_${scopePart}_${datePart}`,
    'GRN_Supplier_Accounts_Report',
  );
}

export function buildSupplierAccountsReportCsv(data: SupplierAccountsReportData): {
  headers: string[];
  rows: (string | number | null | undefined)[][];
  filenameBase: string;
} {
  const rows: (string | number | null | undefined)[][] = [
    ['Supplier', data.supplierName, '', '', '', '', '', '', '', ''],
    ['Report Scope', data.scopeLabel, '', '', '', '', '', '', '', ''],
    ['Site Filter', data.siteLabel, '', '', '', '', '', '', '', ''],
    ['Date Range', data.dateRangeLabel, '', '', '', '', '', '', '', ''],
    ['Generated', data.generatedAtLabel, '', '', '', '', '', '', '', ''],
    [],
    SUPPLIER_ACCOUNTS_CSV_HEADERS,
  ];

  for (const item of data.entries) {
    const presentation = getLedgerEntryPresentation(item);
    const hasQuantity = item.quantity !== null && Number.isFinite(item.quantity);
    const hasRate = item.rate !== null && Number.isFinite(item.rate);
    const cashOutVal = item.cashImpact === 'out' ? roundCurrency(item.cashAmount) : 0;

    rows.push([
      item.date || '',
      item.siteName || 'Unknown Site',
      presentation.typeLabel,
      item.description || '',
      hasQuantity ? item.quantity : '',
      item.unit ?? '',
      hasRate ? roundCurrency(item.rate as number) : '',
      roundCurrency(item.amount),
      roundCurrency(item.costImpact),
      cashOutVal,
    ]);
  }

  if (data.siteBreakdown.length > 0) {
    rows.push([]);
    rows.push(['SITE-WISE BREAKDOWN', 'Transactions', 'Purchases & Expenses', 'Cash Paid Out', '', '', '', '', '', '']);
    for (const site of data.siteBreakdown) {
      rows.push([
        site.siteName,
        site.transactionCount,
        roundCurrency(site.purchaseExpenseTotal),
        roundCurrency(site.cashOutTotal),
        '',
        '',
        '',
        '',
        '',
        '',
      ]);
    }
  }

  rows.push([]);
  rows.push(['FINANCIAL TOTALS', '', '', '', '', '', '', '', '', '']);
  rows.push(['Total Records', data.summary.matchingCount, '', '', '', '', '', '', '', '']);
  rows.push(['Sites Active', data.summary.siteCount, '', '', '', '', '', '', '', '']);
  rows.push(['Total Purchases & Expenses', roundCurrency(data.summary.purchaseExpenseTotal), '', '', '', '', '', '', '', '']);
  rows.push(['Total Cash Paid Out', roundCurrency(data.summary.cashOutTotal), '', '', '', '', '', '', '', '']);
  if (data.summary.cashInTotal > 0) {
    rows.push(['Total Cash Received', roundCurrency(data.summary.cashInTotal), '', '', '', '', '', '', '', '']);
  }

  if (data.summary.quantityTotalsByUnit.length > 0) {
    rows.push([]);
    rows.push(['QUANTITY TOTALS BY UNIT', 'Total Quantity', '', '', '', '', '', '', '', '']);
    for (const unitTotal of data.summary.quantityTotalsByUnit) {
      rows.push([unitTotal.unit, unitTotal.totalQuantity, '', '', '', '', '', '', '', '']);
    }
  }

  return {
    headers: ['GRN Construction - Supplier Accounts Report', '', '', '', '', '', '', '', '', ''],
    rows,
    filenameBase: buildSupplierAccountsExportFilename(
      data.supplierName,
      data.scopeLabel === 'Filtered Results' ? 'filtered' : 'full',
      data.dateRangeLabel,
    ),
  };
}

export function buildSupplierAccountsReportPdfHtml(data: SupplierAccountsReportData): string {
  const { summary } = data;
  const hasDistinctCashOut =
    roundCurrency(summary.cashOutTotal) !== roundCurrency(summary.purchaseExpenseTotal);

  const siteRowsHtml =
    data.siteBreakdown.length > 0
      ? data.siteBreakdown
          .map(
            (s) => `<tr>
              <td>${escapeHtml(s.siteName)}</td>
              <td class="num">${escapeHtml(String(s.transactionCount))}</td>
              <td class="num amt-out">${escapeHtml(formatCurrency(s.purchaseExpenseTotal))}</td>
              <td class="num amt-out">${escapeHtml(formatCurrency(s.cashOutTotal))}</td>
            </tr>`,
          )
          .join('')
      : `<tr><td colspan="4" style="text-align:center;color:${REPORT_PDF_THEME.textSecondary};padding:14px;">No site breakdown available.</td></tr>`;

  const transactionRowsHtml =
    data.entries.length > 0
      ? data.entries
          .map((item) => {
            const presentation = getLedgerEntryPresentation(item);
            const qtyText =
              item.quantity !== null && Number.isFinite(item.quantity)
                ? String(item.quantity)
                : '—';
            const unitText = item.unit && item.unit.trim() ? item.unit.trim() : '—';
            const rateText =
              item.rate !== null && Number.isFinite(item.rate)
                ? formatCurrency(item.rate)
                : '—';
            const amountClass =
              presentation.amountTone === 'success'
                ? 'amt-in'
                : presentation.amountTone === 'error'
                  ? 'amt-out'
                  : 'amt-neutral';
            const amountText = `${presentation.amountPrefix}${formatCurrency(item.amount)}`;

            return `<tr>
              <td style="white-space:nowrap;">${escapeHtml(formatReportDateLabel(item.date))}</td>
              <td>${escapeHtml(item.siteName || 'Unknown Site')}</td>
              <td><span class="type-pill">${escapeHtml(presentation.typeLabel)}</span></td>
              <td>${escapeHtml(item.description || '—')}</td>
              <td class="num">${escapeHtml(qtyText)}</td>
              <td>${escapeHtml(unitText)}</td>
              <td class="num">${escapeHtml(rateText)}</td>
              <td class="num amount ${amountClass}">${escapeHtml(amountText)}</td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="8" style="text-align:center;color:${REPORT_PDF_THEME.textSecondary};padding:18px;">No matching supplier transactions.</td></tr>`;

  const unitTotalsHtml =
    summary.quantityTotalsByUnit.length > 0
      ? `<div class="unit-section">
          <div class="section-title">Quantity Totals by Unit</div>
          <div class="unit-pills">
            ${summary.quantityTotalsByUnit
              .map(
                (q) =>
                  `<span class="unit-pill"><strong>${escapeHtml(String(q.totalQuantity))}</strong> ${escapeHtml(q.unit)}</span>`,
              )
              .join('')}
          </div>
        </div>`
      : '';

  const headerHtml =
    typeof buildSharedReportPdfHeaderHtml === 'function'
      ? buildSharedReportPdfHeaderHtml({
          reportTitle: 'Supplier Accounts Report',
          logoSrc: GRN_LOGO_BASE64,
          generatedAtLabel: data.generatedAtLabel,
          recordCount: summary.matchingCount,
          recordLabel: 'Entries',
        })
      : '';

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>${getSharedReportPdfStyles()}</style>
  </head>
  <body>
    ${headerHtml}

    <div class="meta-box">
      <strong>Supplier:</strong> ${escapeHtml(data.supplierName)} &nbsp;|&nbsp;
      <strong>Scope:</strong> ${escapeHtml(data.scopeLabel)} &nbsp;|&nbsp;
      <strong>Site:</strong> ${escapeHtml(data.siteLabel)} &nbsp;|&nbsp;
      <strong>Period:</strong> ${escapeHtml(data.dateRangeLabel)}
    </div>

    <div class="summary-grid">
      <div class="summary-card">
        <div class="summary-label">Total Expense</div>
        <div class="summary-value" style="color:${REPORT_PDF_THEME.amountOut};">${escapeHtml(formatCurrency(summary.purchaseExpenseTotal))}</div>
      </div>
      ${
        hasDistinctCashOut
          ? `<div class="summary-card">
              <div class="summary-label">Cash Paid Out</div>
              <div class="summary-value" style="color:${REPORT_PDF_THEME.amountOut};">${escapeHtml(formatCurrency(summary.cashOutTotal))}</div>
            </div>`
          : ''
      }
      <div class="summary-card">
        <div class="summary-label">Sites Active</div>
        <div class="summary-value">${escapeHtml(String(summary.siteCount))}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Transactions</div>
        <div class="summary-value">${escapeHtml(String(summary.matchingCount))}</div>
      </div>
    </div>

    ${unitTotalsHtml}

    <div class="section-title">Site-Wise Breakdown</div>
    <table>
      <thead>
        <tr>
          <th>Site</th>
          <th class="num">Entries</th>
          <th class="num">Total Expense</th>
          <th class="num">Cash Paid Out</th>
        </tr>
      </thead>
      <tbody>
        ${siteRowsHtml}
      </tbody>
    </table>

    <div class="section-title">Consolidated Transactions</div>
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Site</th>
          <th>Transaction Type</th>
          <th>Description</th>
          <th class="num">Qty</th>
          <th>Unit</th>
          <th class="num">Rate</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${transactionRowsHtml}
      </tbody>
    </table>

    <div class="footer">GRN Construction · Supplier Accounts Report</div>
  </body>
</html>`;
}
