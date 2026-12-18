import { GRN_LOGO_BASE64 } from '@/constants/logoDataUri';
import type { SiteItem } from '@/types/dashboard';
import type { ExpenseRow, MaterialRow, SiteLaborDailyRow } from '@/types/database';
import { buildUnifiedLedgerEntries, type UnifiedLedgerItem } from '@/lib/siteAccounts';
import { formatCurrency, fromPaise, roundCurrency, toPaise } from '@/lib/finance';
import { isDateStrInRange, type ReportDateRange } from '@/lib/reportsCalculations';
import {
  REPORT_PDF_THEME,
  buildSharedReportPdfHeaderHtml,
  escapeHtml,
  formatReportDateLabel,
  getSharedReportPdfStyles,
  sanitizeExportFilenameBase,
} from '@/lib/exportUtils';

export interface SmartSearchEntry {
  id: string;
  siteId: string;
  siteName: string;
  ownerId: string;
  date: string;
  description: string;
  entryKind: UnifiedLedgerItem['entryKind'];
  sellerName: string | null;
  quantity: number | null;
  unit: string | null;
  rate: number | null;
  notes: string | null;
  amount: number;
}

export interface SmartSearchResult {
  entries: SmartSearchEntry[];
  matchingCount: number;
  totalAmount: number;
}

function buildNotesLookup(
  expenses: readonly ExpenseRow[],
  materials: readonly MaterialRow[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const e of expenses) {
    const trimmed = e.notes?.trim();
    if (trimmed) {
      map.set(`expenses:${e.id}`, trimmed);
    }
  }
  for (const m of materials) {
    const trimmed = m.remarks?.trim();
    if (trimmed) {
      map.set(`materials:${m.id}`, trimmed);
    }
  }
  return map;
}

/**
 * Builds and filters Smart Search entries from the unified Site Accounts ledger.
 * Includes construction expenses, material purchases, historical materials, and
 * aggregated daily labour wages without duplication or double counting.
 */
export function buildSmartSearchResults(params: {
  sites: readonly Pick<SiteItem, 'id' | 'name'>[];
  ownerId?: string | null;
  selectedSiteId: string;
  dateRange: ReportDateRange;
  searchQuery: string;
  expenses: readonly ExpenseRow[];
  materials: readonly MaterialRow[];
  laborRows: readonly SiteLaborDailyRow[];
}): SmartSearchResult {
  const {
    sites,
    ownerId,
    selectedSiteId,
    dateRange,
    searchQuery,
    expenses,
    materials,
    laborRows,
  } = params;

  const normalizedOwnerId = (ownerId ?? '').trim();
  const siteFilter = selectedSiteId === 'all' ? undefined : selectedSiteId;
  const allowedSiteIds = new Set(sites.map((s) => s.id));
  const siteNameById = new Map(sites.map((s) => [s.id, s.name]));
  const notesLookup = buildNotesLookup(expenses, materials);
  const query = searchQuery.trim().toLowerCase();

  const unified = buildUnifiedLedgerEntries({
    siteId: siteFilter,
    expenses,
    materials,
    laborRows,
  });

  const entries: SmartSearchEntry[] = [];
  let totalPaise = 0;

  for (const item of unified) {
    if (normalizedOwnerId && item.ownerId && item.ownerId !== normalizedOwnerId) {
      continue;
    }
    if (allowedSiteIds.size > 0 && !allowedSiteIds.has(item.siteId)) {
      continue;
    }
    // Only project cost entries (excludes cash movements & linked duplicates)
    if (item.costImpact <= 0) {
      continue;
    }
    if (!dateRange.isAllTime && !isDateStrInRange(item.date, dateRange)) {
      continue;
    }

    const siteName = siteNameById.get(item.siteId) || 'Unknown Site';
    const sellerName = item.supplierName?.trim() || null;

    if (query) {
      const descMatch = item.description.toLowerCase().includes(query);
      const sellerMatch = sellerName ? sellerName.toLowerCase().includes(query) : false;
      const siteMatch = siteName.toLowerCase().includes(query);
      if (!descMatch && !sellerMatch && !siteMatch) {
        continue;
      }
    }

    const amount = roundCurrency(item.costImpact);
    totalPaise += toPaise(amount);

    entries.push({
      id: item.id,
      siteId: item.siteId,
      siteName,
      ownerId: item.ownerId,
      date: item.date,
      description: item.description,
      entryKind: item.entryKind,
      sellerName,
      quantity: item.quantity,
      unit: item.unit,
      rate: item.rate,
      notes: notesLookup.get(item.id) ?? null,
      amount,
    });
  }

  return {
    entries,
    matchingCount: entries.length,
    totalAmount: fromPaise(totalPaise),
  };
}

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

export type ReportListItem =
  | {
      type: 'header';
      id: string;
      date: string;
      count: number;
    }
  | {
      type: 'entry';
      id: string;
      entry: SmartSearchEntry;
    };

/**
 * Groups report entries by date (preserving order) into a flat list of
 * compact date headers and entry items for virtualized FlatList rendering.
 */
export function groupReportEntriesByDate(entries: readonly SmartSearchEntry[]): ReportListItem[] {
  const grouped = new Map<string, SmartSearchEntry[]>();

  for (const entry of entries) {
    const dateKey = (entry.date ?? '').trim();
    const bucket = grouped.get(dateKey);
    if (bucket) {
      bucket.push(entry);
    } else {
      grouped.set(dateKey, [entry]);
    }
  }

  const items: ReportListItem[] = [];
  for (const [dateKey, group] of grouped) {
    items.push({
      type: 'header',
      id: `header:${dateKey || 'unknown'}`,
      date: dateKey,
      count: group.length,
    });
    for (const entry of group) {
      items.push({
        type: 'entry',
        id: entry.id,
        entry,
      });
    }
  }

  return items;
}
