import { GRN_LOGO_BASE64 } from '@/constants/logoDataUri';
import {
  REPORT_PDF_THEME,
  buildSharedReportPdfHeaderHtml,
  escapeHtml,
  formatReportDateLabel,
  getSharedReportPdfStyles,
} from '@/lib/exportUtils';
import { formatCurrency } from '@/lib/finance';
import {
  formatLedgerEntryTitle,
  getLedgerEntryPresentation,
  getWeeklySalaryDisplayMetadata,
} from '@/lib/siteAccountsLedger';
import type { SiteAccountsReportData } from './siteAccountsReportData';

export function buildSiteAccountsReportPdfHtml(data: SiteAccountsReportData): string {
  const { summary } = data;
  const balanceColor =
    summary.balance >= 0 ? REPORT_PDF_THEME.amountIn : REPORT_PDF_THEME.amountOut;
  const showBudgetCard =
    data.scopeLabel === 'Full Site Accounts' &&
    data.totalBudget !== null &&
    data.totalBudget > 0;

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
            const supplierText =
              !salaryDisplay && item.supplierName && item.supplierName.trim()
                ? item.supplierName.trim()
                : '—';

            const salaryMeta = salaryDisplay
              ? [salaryDisplay.workGroupsLabel, salaryDisplay.salaryPeriodLabel]
                  .filter(Boolean)
                  .join(' · ')
              : '';
            const descText = salaryDisplay
              ? [salaryDisplay.title, salaryMeta].filter(Boolean).join(' — ')
              : item.entryKind === 'labour_wages' && item.labourMeta && item.labourMeta.workersCount > 0
                ? `${formatLedgerEntryTitle(item) || '—'} (${item.labourMeta.workersCount} worker${item.labourMeta.workersCount === 1 ? '' : 's'})`
                : formatLedgerEntryTitle(item) || '—';

            const amountClass =
              presentation.amountTone === 'success'
                ? 'amt-in'
                : presentation.amountTone === 'error'
                  ? 'amt-out'
                  : 'amt-neutral';
            const amountText = `${presentation.amountPrefix}${formatCurrency(item.amount)}`;

            return `<tr>
              <td style="white-space:nowrap;">${escapeHtml(formatReportDateLabel(item.date))}</td>
              <td><span class="type-pill">${escapeHtml(presentation.typeLabel)}</span></td>
              <td>${escapeHtml(descText)}</td>
              <td>${escapeHtml(supplierText)}</td>
              <td class="num">${escapeHtml(qtyText)}</td>
              <td>${escapeHtml(unitText)}</td>
              <td class="num">${escapeHtml(rateText)}</td>
              <td class="num amount ${amountClass}">${escapeHtml(amountText)}</td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="8" style="text-align:center;color:${REPORT_PDF_THEME.textSecondary};padding:18px;">No matching site account entries.</td></tr>`;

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

  const budgetCardHtml = showBudgetCard
    ? `<div class="summary-card">
        <div class="summary-label">Total Budget</div>
        <div class="summary-value">${escapeHtml(formatCurrency(data.totalBudget as number))}</div>
      </div>`
    : '';

  const headerHtml =
    typeof buildSharedReportPdfHeaderHtml === 'function'
      ? buildSharedReportPdfHeaderHtml({
          reportTitle: 'Site Accounts Report',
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
      <div><strong>Site:</strong> ${escapeHtml(data.siteName)} &nbsp;|&nbsp; <strong>Scope:</strong> ${escapeHtml(data.scopeLabel)} &nbsp;|&nbsp; <strong>Period:</strong> ${escapeHtml(data.dateRangeLabel)}</div>
      ${data.activeFilterSummary ? `<div><strong>Filters:</strong> ${escapeHtml(data.activeFilterSummary)}</div>` : ''}
    </div>

    <div class="summary-grid">
      ${budgetCardHtml}
      <div class="summary-card">
        <div class="summary-label">Received Amount</div>
        <div class="summary-value" style="color:${REPORT_PDF_THEME.amountIn};">${escapeHtml(formatCurrency(summary.paymentIn))}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Total Expense</div>
        <div class="summary-value" style="color:${REPORT_PDF_THEME.amountOut};">${escapeHtml(formatCurrency(summary.expensesTotal))}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Balance Amount</div>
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
