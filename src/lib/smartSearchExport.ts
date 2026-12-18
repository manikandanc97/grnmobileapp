import { GRN_LOGO_BASE64 } from '@/constants/logoDataUri';
import { formatCurrency } from '@/lib/finance';
import type { ReportDateRange } from '@/lib/reportsCalculations';
import {
  REPORT_PDF_THEME,
  buildSharedReportPdfHeaderHtml,
  escapeHtml,
  formatReportDateLabel,
  getSharedReportPdfStyles,
  sanitizeExportFilenameBase,
} from '@/lib/exportUtils';
import type { SmartSearchResult } from './smartSearchBuilder';

export function formatSearchDateLabel(dateRange: ReportDateRange): string {
  return dateRange.isAllTime ? 'All Time' : `${dateRange.start} to ${dateRange.end}`;
}

export interface SmartSearchExportMeta {
  searchQuery: string;
  siteLabel: string;
  dateRange: ReportDateRange;
  generatedAtLabel?: string;
}

export function buildSmartSearchCsv(
  result: SmartSearchResult,
  meta: SmartSearchExportMeta,
): {
  headers: string[];
  rows: (string | number | null)[][];
  filenameBase: string;
} {
  const headers = ['Date', 'Site', 'Description', 'Seller', 'Quantity', 'Unit', 'Rate', 'Amount'];

  const rows: (string | number | null)[][] = result.entries.map((entry) => [
    entry.date,
    entry.siteName,
    entry.description,
    entry.sellerName ?? '',
    entry.quantity,
    entry.unit ?? '',
    entry.rate,
    entry.amount,
  ]);

  rows.push([
    'GRAND TOTAL',
    meta.siteLabel,
    `${result.matchingCount} ${result.matchingCount === 1 ? 'entry' : 'entries'}${meta.searchQuery.trim() ? ` (Search: "${meta.searchQuery.trim()}")` : ''}`,
    formatSearchDateLabel(meta.dateRange),
    null,
    '',
    null,
    result.totalAmount,
  ]);

  const dateTag = meta.dateRange.isAllTime
    ? 'All_Time'
    : `${meta.dateRange.start}_${meta.dateRange.end}`;
  const filenameBase = sanitizeExportFilenameBase(`GRN_Reports_${dateTag}`, 'GRN_Reports');

  return { headers, rows, filenameBase };
}

export function buildSmartSearchPdfHtml(
  result: SmartSearchResult,
  meta: SmartSearchExportMeta,
): string {
  const searchDisplay = meta.searchQuery.trim() ? `"${meta.searchQuery.trim()}"` : 'All Entries';
  const styles =
    typeof getSharedReportPdfStyles === 'function' ? getSharedReportPdfStyles() : '';
  const fmtDate = (d: string) =>
    typeof formatReportDateLabel === 'function' ? formatReportDateLabel(d) : d;

  const rowsHtml =
    result.entries.length > 0
      ? result.entries
          .map((entry) => {
            const isIncoming =
              entry.entryKind === 'payment_in' || entry.entryKind === 'cash_in';
            const amtClass = isIncoming ? 'amt-in' : 'amt-out';
            const amtPrefix = isIncoming ? '+' : '';
            return `<tr>
        <td style="white-space:nowrap;">${escapeHtml(fmtDate(entry.date))}</td>
        <td>${escapeHtml(entry.siteName)}</td>
        <td>${escapeHtml(entry.description)}</td>
        <td>${escapeHtml(entry.sellerName || '—')}</td>
        <td class="num">${entry.quantity !== null && Number.isFinite(entry.quantity) ? entry.quantity : '—'}</td>
        <td>${escapeHtml(entry.unit || '—')}</td>
        <td class="num">${entry.rate !== null && Number.isFinite(entry.rate) ? escapeHtml(formatCurrency(entry.rate)) : '—'}</td>
        <td class="num amount ${amtClass}">${escapeHtml(`${amtPrefix}${formatCurrency(entry.amount)}`)}</td>
      </tr>`;
          })
          .join('')
      : `<tr><td colspan="8" style="text-align:center;color:${REPORT_PDF_THEME?.textSecondary ?? '#607376'};padding:18px;">No matching report entries.</td></tr>`;

  const headerHtml =
    typeof buildSharedReportPdfHeaderHtml === 'function'
      ? buildSharedReportPdfHeaderHtml({
          reportTitle: 'GRN Reports',
          logoSrc: GRN_LOGO_BASE64,
          generatedAtLabel: meta.generatedAtLabel,
          recordCount: result.matchingCount,
          recordLabel: 'Entries',
        })
      : '';

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>${styles}</style>
  </head>
  <body>
    ${headerHtml}

    <div class="meta-box">
      <strong>Search:</strong> ${escapeHtml(searchDisplay)} &nbsp;|&nbsp;
      <strong>Site:</strong> ${escapeHtml(meta.siteLabel)} &nbsp;|&nbsp;
      <strong>Period:</strong> ${escapeHtml(formatSearchDateLabel(meta.dateRange))}
    </div>

    <div class="summary-grid">
      <div class="summary-card">
        <div class="summary-label">Matching Entries</div>
        <div class="summary-value">${escapeHtml(String(result.matchingCount))}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Grand Total</div>
        <div class="summary-value" style="color:${REPORT_PDF_THEME?.primary ?? '#0F5D71'};">${escapeHtml(formatCurrency(result.totalAmount))}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Site</th>
          <th>Description</th>
          <th>Seller</th>
          <th class="num">Qty</th>
          <th>Unit</th>
          <th class="num">Rate</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
      <tfoot>
        <tr>
          <td colspan="7">GRAND TOTAL (${result.matchingCount} ${result.matchingCount === 1 ? 'entry' : 'entries'})</td>
          <td class="num amount">${escapeHtml(formatCurrency(result.totalAmount))}</td>
        </tr>
      </tfoot>
    </table>

    <div class="footer">GRN Construction · Reports</div>
  </body>
</html>`;
}
