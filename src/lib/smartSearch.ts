import type { SiteItem } from '@/types/dashboard';
import type { ExpenseRow, MaterialRow, SiteLaborDailyRow } from '@/types/database';
import { buildUnifiedLedgerEntries, type UnifiedLedgerItem } from '@/lib/siteAccounts';
import { formatCurrency, fromPaise, roundCurrency, toPaise } from '@/lib/finance';
import { isDateStrInRange, type ReportDateRange } from '@/lib/reportsCalculations';
import { escapeHtml, sanitizeExportFilenameBase } from '@/lib/exportUtils';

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
  const rowsHtml = result.entries
    .map(
      (entry) => `<tr>
        <td>${escapeHtml(entry.date)}</td>
        <td>${escapeHtml(entry.siteName)}</td>
        <td>${escapeHtml(entry.description)}</td>
        <td>${escapeHtml(entry.sellerName || '—')}</td>
        <td style="text-align:right;">${entry.quantity !== null && Number.isFinite(entry.quantity) ? entry.quantity : '—'}</td>
        <td>${escapeHtml(entry.unit || '—')}</td>
        <td style="text-align:right;">${entry.rate !== null && Number.isFinite(entry.rate) ? escapeHtml(formatCurrency(entry.rate)) : '—'}</td>
        <td style="text-align:right;font-weight:600;">${escapeHtml(formatCurrency(entry.amount))}</td>
      </tr>`,
    )
    .join('');

  return `
    <html>
      <head>
        <style>
          body { font-family: sans-serif; padding: 20px; color: #173C43; background: #FFFFFF; }
          h1 { color: #0F5D71; margin: 0 0 6px 0; font-size: 20px; }
          .meta { color: #607376; font-size: 12px; margin-bottom: 14px; line-height: 1.5; }
          .summary { display: flex; justify-content: space-between; background: #E7F0F2; border: 1px solid #DFE7E3; border-radius: 6px; padding: 10px 14px; margin-bottom: 14px; font-size: 13px; }
          .summary strong { color: #0F5D71; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; }
          th, td { border: 1px solid #DFE7E3; padding: 7px; vertical-align: top; }
          th { background: #0F5D71; color: #FFFFFF; text-align: left; }
          tfoot td { font-weight: bold; background: #F0F4F1; color: #173C43; }
        </style>
      </head>
      <body>
        <h1>GRN Construction — Reports</h1>
        <div class="meta">
          <strong>Search:</strong> ${escapeHtml(searchDisplay)} &nbsp;|&nbsp;
          <strong>Site:</strong> ${escapeHtml(meta.siteLabel)} &nbsp;|&nbsp;
          <strong>Period:</strong> ${escapeHtml(formatSearchDateLabel(meta.dateRange))}
        </div>
        <div class="summary">
          <span><strong>Matching Entries:</strong> ${result.matchingCount}</span>
          <span><strong>Grand Total:</strong> ${escapeHtml(formatCurrency(result.totalAmount))}</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Site</th>
              <th>Description</th>
              <th>Seller</th>
              <th style="text-align:right;">Qty</th>
              <th>Unit</th>
              <th style="text-align:right;">Rate</th>
              <th style="text-align:right;">Amount</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <td colspan="7">GRAND TOTAL (${result.matchingCount} ${result.matchingCount === 1 ? 'entry' : 'entries'})</td>
              <td style="text-align:right;">${escapeHtml(formatCurrency(result.totalAmount))}</td>
            </tr>
          </tfoot>
        </table>
      </body>
    </html>
  `;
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
