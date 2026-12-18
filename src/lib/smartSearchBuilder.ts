import type { SiteItem } from '@/types/dashboard';
import type { ExpenseRow, MaterialRow, SiteLaborDailyRow } from '@/types/database';
import { buildUnifiedLedgerEntries, type UnifiedLedgerItem } from '@/lib/siteAccounts';
import { fromPaise, roundCurrency, toPaise } from '@/lib/finance';
import { isDateStrInRange, type ReportDateRange } from '@/lib/reportsCalculations';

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
