import { GRN_LOGO_BASE64 } from '@/constants/logoDataUri';
import {
  REPORT_PDF_THEME,
  buildSharedReportPdfHeaderHtml,
  escapeHtml,
  formatReportDateLabel,
  getSharedReportPdfStyles,
} from '@/lib/exportUtils';
import { formatCurrency, roundCurrency } from '@/lib/finance';
import { getLedgerEntryPresentation } from '@/lib/siteAccountsLedger';
import type { SupplierAccountsReportData } from './supplierAccountsReportData';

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
