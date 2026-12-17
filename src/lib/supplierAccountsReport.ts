import { GRN_LOGO_BASE64 } from '@/constants/logoDataUri';
import { formatDate } from '@/lib/dateUtils';
import { escapeHtml, sanitizeExportFilenameBase } from '@/lib/exportUtils';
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

  const siteRowsHtml =
    data.siteBreakdown.length > 0
      ? data.siteBreakdown
          .map(
            (s) => `<tr>
              <td>${escapeHtml(s.siteName)}</td>
              <td class="num">${escapeHtml(String(s.transactionCount))}</td>
              <td class="num">${escapeHtml(formatCurrency(s.purchaseExpenseTotal))}</td>
              <td class="num">${escapeHtml(formatCurrency(s.cashOutTotal))}</td>
            </tr>`,
          )
          .join('')
      : `<tr><td colspan="4" style="text-align:center;color:#607376;padding:14px;">No site breakdown available.</td></tr>`;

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

            return `<tr>
              <td style="white-space:nowrap;">${escapeHtml(item.date || '—')}</td>
              <td>${escapeHtml(item.siteName || 'Unknown Site')}</td>
              <td><span class="type-pill">${escapeHtml(presentation.typeLabel)}</span></td>
              <td>${escapeHtml(item.description || '—')}</td>
              <td class="num">${escapeHtml(qtyText)}</td>
              <td>${escapeHtml(unitText)}</td>
              <td class="num">${escapeHtml(rateText)}</td>
              <td class="num amount">${escapeHtml(formatCurrency(item.amount))}</td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="8" style="text-align:center;color:#607376;padding:18px;">No matching supplier transactions.</td></tr>`;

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

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      @page { margin: 18px; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
        color: #173C43;
        margin: 0;
        padding: 16px;
        font-size: 11px;
        line-height: 1.4;
      }
      .header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        border-bottom: 2px solid #247252;
        padding-bottom: 12px;
        margin-bottom: 14px;
      }
      .brand-row {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .logo {
        width: 40px;
        height: 40px;
        border-radius: 6px;
        object-fit: contain;
      }
      .brand-title {
        font-size: 16px;
        font-weight: 800;
        color: #173C43;
      }
      .brand-sub {
        font-size: 11px;
        color: #247252;
        font-weight: 600;
      }
      .meta-right {
        text-align: right;
        font-size: 10px;
        color: #607376;
      }
      .meta-box {
        background: #F4F7F8;
        border: 1px solid #D9E2E5;
        border-radius: 6px;
        padding: 10px 12px;
        margin-bottom: 12px;
      }
      .meta-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 16px;
      }
      .meta-item {
        min-width: 120px;
      }
      .meta-label {
        font-size: 9px;
        text-transform: uppercase;
        letter-spacing: 0.4px;
        color: #607376;
      }
      .meta-val {
        font-size: 12px;
        font-weight: 700;
        color: #173C43;
      }
      .summary-grid {
        display: flex;
        gap: 10px;
        margin-bottom: 14px;
      }
      .summary-card {
        flex: 1;
        border: 1px solid #D9E2E5;
        border-radius: 6px;
        padding: 9px 10px;
        background: #FFFFFF;
      }
      .summary-label {
        font-size: 9px;
        text-transform: uppercase;
        color: #607376;
      }
      .summary-value {
        font-size: 14px;
        font-weight: 800;
        margin-top: 2px;
        color: #173C43;
      }
      .section-title {
        font-size: 11px;
        font-weight: 700;
        color: #173C43;
        margin: 12px 0 6px;
        text-transform: uppercase;
        letter-spacing: 0.3px;
      }
      .unit-section {
        margin-bottom: 12px;
      }
      .unit-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .unit-pill {
        background: #F4F7F8;
        border: 1px solid #D9E2E5;
        border-radius: 999px;
        padding: 3px 9px;
        font-size: 10px;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        margin-top: 4px;
      }
      th {
        background: #173C43;
        color: #FFFFFF;
        font-size: 9.5px;
        text-align: left;
        padding: 6px 7px;
        font-weight: 600;
      }
      th.num, td.num {
        text-align: right;
      }
      td {
        padding: 6px 7px;
        border-bottom: 1px solid #E5ECEE;
        vertical-align: top;
      }
      tr:nth-child(even) td {
        background: #FAFCFC;
      }
      .type-pill {
        display: inline-block;
        background: #E8F3EE;
        color: #247252;
        border-radius: 4px;
        padding: 1px 5px;
        font-size: 9px;
        font-weight: 600;
        white-space: nowrap;
      }
      .amount {
        font-weight: 700;
        white-space: nowrap;
      }
    </style>
  </head>
  <body>
    <div class="header">
      <div class="brand-row">
        <img src="${GRN_LOGO_BASE64}" class="logo" />
        <div>
          <div class="brand-title">GRN Construction</div>
          <div class="brand-sub">Cross-Site Supplier Accounts Report</div>
        </div>
      </div>
      <div class="meta-right">
        <div>Generated: ${escapeHtml(data.generatedAtLabel)}</div>
        <div>Records: ${escapeHtml(String(summary.matchingCount))}</div>
      </div>
    </div>

    <div class="meta-box">
      <div class="meta-grid">
        <div class="meta-item">
          <div class="meta-label">Supplier</div>
          <div class="meta-val">${escapeHtml(data.supplierName)}</div>
        </div>
        <div class="meta-item">
          <div class="meta-label">Scope</div>
          <div class="meta-val">${escapeHtml(data.scopeLabel)}</div>
        </div>
        <div class="meta-item">
          <div class="meta-label">Site Filter</div>
          <div class="meta-val">${escapeHtml(data.siteLabel)}</div>
        </div>
        <div class="meta-item">
          <div class="meta-label">Date Range</div>
          <div class="meta-val">${escapeHtml(data.dateRangeLabel)}</div>
        </div>
      </div>
    </div>

    <div class="summary-grid">
      <div class="summary-card">
        <div class="summary-label">Purchases &amp; Expenses</div>
        <div class="summary-value">${escapeHtml(formatCurrency(summary.purchaseExpenseTotal))}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Cash Paid Out</div>
        <div class="summary-value" style="color:#B8413D;">${escapeHtml(formatCurrency(summary.cashOutTotal))}</div>
      </div>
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
          <th class="num">Records</th>
          <th class="num">Purchases &amp; Expenses</th>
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
          <th>Type</th>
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
  </body>
</html>`;
}
