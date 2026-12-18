import { GRN_LOGO_BASE64 } from '@/constants/logoDataUri';
import { formatDate } from '@/lib/dateUtils';
import { escapeHtml, sanitizeExportFilenameBase } from '@/lib/exportUtils';
import { formatCurrency, roundCurrency } from '@/lib/finance';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  computeFilteredLedgerSummary,
  formatLedgerEntryTitle,
  getLedgerDateRangeLabel,
  getLedgerEntryPresentation,
  getLedgerTransactionTypeLabel,
  getWeeklySalaryDisplayMetadata,
  type FilteredLedgerSummary,
  type SiteAccountLedgerFilters,
} from '@/lib/siteAccountsLedger';

export type SiteAccountsExportScope = 'full' | 'filtered';
export type SiteAccountsExportFormat = 'pdf' | 'csv';

export interface SiteAccountsReportOptions {
  siteName: string;
  siteId?: string;
  scope: SiteAccountsExportScope;
  filters: SiteAccountLedgerFilters;
  entries: readonly UnifiedLedgerItem[];
  generatedAt?: Date;
}

export interface SiteAccountsReportData {
  siteName: string;
  scopeLabel: string;
  dateRangeLabel: string;
  activeFilterSummary: string | null;
  generatedAtLabel: string;
  entries: UnifiedLedgerItem[];
  summary: FilteredLedgerSummary;
}

export const SITE_ACCOUNTS_CSV_HEADERS: string[] = [
  'Date',
  'Transaction Type',
  'Description',
  'Supplier',
  'Quantity',
  'Unit',
  'Rate',
  'Amount',
];

function buildActiveFilterSummary(
  scope: SiteAccountsExportScope,
  filters: SiteAccountLedgerFilters,
): string | null {
  if (scope !== 'filtered') return null;

  const parts: string[] = [];
  if (filters.transactionType !== 'all') {
    parts.push(`Type: ${getLedgerTransactionTypeLabel(filters.transactionType)}`);
  }
  if (filters.dateRange !== 'all') {
    parts.push(
      `Period: ${getLedgerDateRangeLabel(
        filters.dateRange,
        filters.customStartDate,
        filters.customEndDate,
      )}`,
    );
  }
  if (filters.query.trim().length > 0) {
    parts.push(`Search: "${filters.query.trim()}"`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function prepareSiteAccountsReportData(
  options: SiteAccountsReportOptions,
): SiteAccountsReportData {
  const normalizedSiteId = options.siteId?.trim() ?? '';
  const scopedEntries = normalizedSiteId
    ? options.entries.filter((item) => item.siteId === normalizedSiteId)
    : options.entries.slice();

  const siteName = (options.siteName ?? '').trim() || 'Site Accounts';
  const scopeLabel =
    options.scope === 'filtered' ? 'Filtered Results' : 'Full Site Accounts';
  const dateRangeLabel =
    options.scope === 'filtered'
      ? getLedgerDateRangeLabel(
          options.filters.dateRange,
          options.filters.customStartDate,
          options.filters.customEndDate,
        )
      : 'All Dates';
  const activeFilterSummary = buildActiveFilterSummary(
    options.scope,
    options.filters,
  );

  const generatedAt = options.generatedAt ?? new Date();
  const generatedAtLabel = formatDate(generatedAt, 'dd MMM yyyy, hh:mm a');
  const summary = computeFilteredLedgerSummary(scopedEntries);

  return {
    siteName,
    scopeLabel,
    dateRangeLabel,
    activeFilterSummary,
    generatedAtLabel,
    entries: scopedEntries,
    summary,
  };
}

export function buildSiteAccountsExportFilename(
  siteName: string,
  scope: SiteAccountsExportScope,
  dateRangeLabel: string,
): string {
  const sitePart = sanitizeExportFilenameBase(siteName, 'Site');
  const scopePart = scope === 'filtered' ? 'Filtered' : 'Full';
  const datePart = sanitizeExportFilenameBase(dateRangeLabel, 'All_Dates');
  return sanitizeExportFilenameBase(
    `GRN_Site_Accounts_${sitePart}_${scopePart}_${datePart}`,
    'GRN_Site_Accounts_Report',
  );
}

export function buildSiteAccountsReportCsv(data: SiteAccountsReportData): {
  headers: string[];
  rows: (string | number | null | undefined)[][];
  filenameBase: string;
} {
  const rows: (string | number | null | undefined)[][] = [
    ['Site Name', data.siteName, '', '', '', '', '', ''],
    ['Report Scope', data.scopeLabel, '', '', '', '', '', ''],
    ['Date Range', data.dateRangeLabel, '', '', '', '', '', ''],
  ];

  if (data.activeFilterSummary) {
    rows.push(['Applied Filters', data.activeFilterSummary, '', '', '', '', '', '']);
  }

  rows.push(['Generated', data.generatedAtLabel, '', '', '', '', '', '']);
  rows.push([]);
  rows.push(SITE_ACCOUNTS_CSV_HEADERS);

  for (const item of data.entries) {
    const presentation = getLedgerEntryPresentation(item);
    const hasQuantity = item.quantity !== null && Number.isFinite(item.quantity);
    const hasRate = item.rate !== null && Number.isFinite(item.rate);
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

    rows.push([
      item.date || '',
      presentation.typeLabel,
      desc,
      supplier,
      hasQuantity ? item.quantity : '',
      item.unit ?? '',
      hasRate ? roundCurrency(item.rate as number) : '',
      roundCurrency(item.amount),
    ]);
  }

  rows.push([]);
  rows.push(['FINANCIAL TOTALS', '', '', '', '', '', '', '']);
  rows.push(['Total Records', data.summary.matchingCount, '', '', '', '', '', '']);
  rows.push(['Total Expense', roundCurrency(data.summary.expensesTotal), '', '', '', '', '', '']);
  rows.push(['Total Payment In', roundCurrency(data.summary.paymentIn), '', '', '', '', '', '']);
  rows.push(['Total Payment Out', roundCurrency(data.summary.paymentOut), '', '', '', '', '', '']);
  rows.push(['Net Balance', roundCurrency(data.summary.balance), '', '', '', '', '', '']);

  if (data.summary.quantityTotalsByUnit.length > 0) {
    rows.push([]);
    rows.push(['QUANTITY TOTALS BY UNIT', 'Total Quantity', '', '', '', '', '', '']);
    for (const unitTotal of data.summary.quantityTotalsByUnit) {
      rows.push([unitTotal.unit, unitTotal.totalQuantity, '', '', '', '', '', '']);
    }
  }

  return {
    headers: ['GRN Construction - Site Accounts Report', '', '', '', '', '', '', ''],
    rows,
    filenameBase: buildSiteAccountsExportFilename(
      data.siteName,
      data.scopeLabel === 'Filtered Results' ? 'filtered' : 'full',
      data.dateRangeLabel,
    ),
  };
}

export function buildSiteAccountsReportPdfHtml(data: SiteAccountsReportData): string {
  const { summary } = data;
  const balanceColor = summary.balance >= 0 ? '#247252' : '#B8413D';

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
            const salaryDisplay =
              item.entryKind === 'labour_settlement'
                ? getWeeklySalaryDisplayMetadata(item)
                : null;
            const supplierText = salaryDisplay
              ? [salaryDisplay.workGroupsLabel, salaryDisplay.salaryPeriodLabel].filter(Boolean).join(' · ') || '—'
              : item.supplierName && item.supplierName.trim()
                ? item.supplierName.trim()
                : '—';

            const descText = salaryDisplay
              ? salaryDisplay.title
              : item.entryKind === 'labour_wages' && item.labourMeta && item.labourMeta.workersCount > 0
                ? `${formatLedgerEntryTitle(item) || '—'} (${item.labourMeta.workersCount} worker${item.labourMeta.workersCount === 1 ? '' : 's'})`
                : formatLedgerEntryTitle(item) || '—';

            return `<tr>
              <td style="white-space:nowrap;">${escapeHtml(item.date || '—')}</td>
              <td><span class="type-pill">${escapeHtml(presentation.typeLabel)}</span></td>
              <td>${escapeHtml(descText)}</td>
              <td>${escapeHtml(supplierText)}</td>
              <td class="num">${escapeHtml(qtyText)}</td>
              <td>${escapeHtml(unitText)}</td>
              <td class="num">${escapeHtml(rateText)}</td>
              <td class="num amount">${escapeHtml(formatCurrency(item.amount))}</td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="8" style="text-align:center;color:#607376;padding:18px;">No matching site account entries.</td></tr>`;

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
        background: #FFFFFF;
      }
      .header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-bottom: 2px solid #0F5D71;
        padding-bottom: 12px;
        margin-bottom: 14px;
      }
      .brand-row {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .logo {
        width: 38px;
        height: 38px;
        border-radius: 6px;
        object-fit: cover;
      }
      .brand-name {
        font-size: 18px;
        font-weight: 700;
        color: #0F5D71;
        margin: 0;
      }
      .report-subtitle {
        font-size: 12px;
        color: #CB863F;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.6px;
        margin-top: 2px;
      }
      .meta-right {
        text-align: right;
        font-size: 11px;
        color: #607376;
        line-height: 1.5;
      }
      .meta-box {
        background: #F8F7F4;
        border: 1px solid #DFE7E3;
        border-radius: 6px;
        padding: 10px 12px;
        margin-bottom: 14px;
        font-size: 12px;
        line-height: 1.6;
      }
      .meta-box strong { color: #0F5D71; }
      .summary-grid {
        display: flex;
        gap: 10px;
        margin-bottom: 14px;
      }
      .summary-card {
        flex: 1;
        border: 1px solid #DFE7E3;
        border-radius: 6px;
        padding: 8px 10px;
        background: #FFFFFF;
      }
      .summary-label {
        font-size: 10px;
        text-transform: uppercase;
        color: #607376;
        font-weight: 600;
        margin-bottom: 3px;
      }
      .summary-value {
        font-size: 14px;
        font-weight: 700;
        color: #173C43;
      }
      .unit-section {
        margin-bottom: 14px;
      }
      .section-title {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        color: #0F5D71;
        letter-spacing: 0.4px;
        margin-bottom: 6px;
      }
      .unit-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .unit-pill {
        display: inline-block;
        background: #E7F0F2;
        border: 1px solid #BBCDC8;
        color: #173C43;
        border-radius: 999px;
        padding: 3px 10px;
        font-size: 11px;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 11px;
      }
      th {
        background: #0F5D71;
        color: #FFFFFF;
        text-align: left;
        padding: 7px 6px;
        font-weight: 600;
        border: 1px solid #0F5D71;
      }
      th.num, td.num {
        text-align: right;
      }
      td {
        border: 1px solid #DFE7E3;
        padding: 6px;
        vertical-align: top;
      }
      tr:nth-child(even) td {
        background: #F8F7F4;
      }
      td.amount {
        font-weight: 700;
        white-space: nowrap;
      }
      .type-pill {
        display: inline-block;
        background: #F0F4F1;
        border: 1px solid #DFE7E3;
        border-radius: 4px;
        padding: 1px 5px;
        font-size: 10px;
        white-space: nowrap;
      }
      .footer {
        margin-top: 14px;
        font-size: 10px;
        color: #607376;
        text-align: right;
      }
    </style>
  </head>
  <body>
    <div class="header">
      <div class="brand-row">
        <img class="logo" src="${GRN_LOGO_BASE64}" alt="GRN Construction" />
        <div>
          <div class="brand-name">GRN Construction</div>
          <div class="report-subtitle">Site Accounts Report</div>
        </div>
      </div>
      <div class="meta-right">
        <div>Generated: ${escapeHtml(data.generatedAtLabel)}</div>
        <div>Records: ${escapeHtml(String(summary.matchingCount))}</div>
      </div>
    </div>

    <div class="meta-box">
      <div><strong>Site:</strong> ${escapeHtml(data.siteName)}</div>
      <div><strong>Scope:</strong> ${escapeHtml(data.scopeLabel)} &nbsp;|&nbsp; <strong>Date Range:</strong> ${escapeHtml(data.dateRangeLabel)}</div>
      ${data.activeFilterSummary ? `<div><strong>Filters:</strong> ${escapeHtml(data.activeFilterSummary)}</div>` : ''}
    </div>

    <div class="summary-grid">
      <div class="summary-card">
        <div class="summary-label">Total Expense</div>
        <div class="summary-value">${escapeHtml(formatCurrency(summary.expensesTotal))}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Total Payment In</div>
        <div class="summary-value" style="color:#247252;">${escapeHtml(formatCurrency(summary.paymentIn))}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Total Payment Out</div>
        <div class="summary-value" style="color:#B8413D;">${escapeHtml(formatCurrency(summary.paymentOut))}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Net Balance</div>
        <div class="summary-value" style="color:${balanceColor};">${escapeHtml(formatCurrency(summary.balance))}</div>
      </div>
    </div>

    ${unitTotalsHtml}

    <div class="section-title">Ledger Transactions</div>
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Transaction Type</th>
          <th>Description</th>
          <th>Supplier</th>
          <th class="num">Quantity</th>
          <th>Unit</th>
          <th class="num">Rate</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${transactionRowsHtml}
      </tbody>
    </table>

    <div class="footer">GRN Construction · Site Accounts Report</div>
  </body>
</html>`;
}
