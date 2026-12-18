import { supabase } from '@/lib/supabase';
import type { SiteItem } from '@/types/dashboard';
import { networkStatus } from '@/services/networkStatus';
import { offlineStorage } from '@/services/offlineStorage';
import { offlineQueue } from '@/services/offlineQueue';
import { ReportDateRange } from '@/lib/reportsCalculations';
import {
  buildSmartSearchResults,
  type SmartSearchEntry,
  type SmartSearchResult,
} from '@/lib/smartSearch';
import {
  invalidateReportsCache,
  fetchReportAllLaborRows,
  fetchReportExpenses,
  fetchReportMaterials,
  type SiteCostSummaryRow,
} from './reportQueries';

export {
  invalidateReportsCache,
  fetchReportAllLaborRows,
  fetchReportExpenses,
  fetchReportMaterials,
};
export type { SiteCostSummaryRow };

export interface ReportsLedgerCursor {
  date: string;
  sourcePriority: number;
  sourceId: string;
}

export interface ReportsLedgerPageResult {
  entries: SmartSearchEntry[];
  nextCursor: ReportsLedgerCursor | null;
  hasMore: boolean;
  matchingCount: number;
  totalAmount: number;
  isCached: boolean;
  isPartialCache: boolean;
  usedServerPagination: boolean;
}

function resolveReportEntryPriority(entry: SmartSearchEntry & { sourcePriority?: number }): number {
  if (typeof entry.sourcePriority === 'number') return entry.sourcePriority;
  if (entry.id.startsWith('expenses:')) return 1;
  if (entry.id.startsWith('site_cash_transactions:')) return 2;
  if (entry.id.startsWith('materials:')) return 3;
  return 4;
}

function resolveReportEntrySourceId(entry: SmartSearchEntry & { sourceId?: string }): string {
  if (typeof entry.sourceId === 'string' && entry.sourceId) return entry.sourceId;
  const parts = entry.id.split(':');
  return parts.length >= 2 ? parts.slice(1).join(':') : entry.id;
}

async function hasPendingReportLocalMutations(userId?: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const queue = await offlineQueue.getQueue(userId);
    return queue.some(
      (op) =>
        (op.status === 'pending' || op.status === 'syncing') &&
        (op.entity_type === 'expenses' ||
          op.entity_type === 'materials' ||
          op.entity_type === 'site_labor' ||
          op.entity_type === 'sites'),
    );
  } catch {
    return false;
  }
}

/**
 * Server-side search and cursor pagination for the unified Reports screen.
 * Falls back to local/cached aggregation when offline, when pending local mutations exist,
 * or when the server RPC is unavailable.
 */
export async function fetchReportsLedgerPage(params: {
  userId?: string;
  sites?: readonly Pick<SiteItem, 'id' | 'name'>[];
  siteId?: string;
  activeSiteIds?: ReadonlySet<string>;
  dateRange?: ReportDateRange;
  searchQuery?: string;
  cursor?: ReportsLedgerCursor | null;
  limit?: number;
  forceRefresh?: boolean;
}): Promise<ReportsLedgerPageResult> {
  const {
    userId = '',
    sites = [],
    siteId,
    activeSiteIds,
    dateRange,
    searchQuery = '',
    cursor = null,
    limit: rawLimit = 20,
    forceRefresh = false,
  } = params;

  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.floor(rawLimit)) : 20;
  const resolvedSiteId = siteId && siteId !== 'all' ? siteId : undefined;
  const startParam = dateRange && !dateRange.isAllTime ? dateRange.start : null;
  const endParam = dateRange && !dateRange.isAllTime ? dateRange.end : null;
  const trimmedQuery = searchQuery.trim();
  const isConnected = networkStatus.getNetworkState().isConnected;
  const rpcFn = (supabase as unknown as {
    rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  }).rpc;

  const hasPendingLocal = await hasPendingReportLocalMutations(userId);
  const page1CacheKey = `reports_ledger_page1_${resolvedSiteId || 'all'}_${startParam || 'all'}_${endParam || 'all'}`;

  if (isConnected && typeof rpcFn === 'function' && !hasPendingLocal) {
    try {
      const { data, error } = await rpcFn.call(supabase, 'get_reports_ledger_page', {
        p_site_id: resolvedSiteId ?? null,
        p_search_query: trimmedQuery || null,
        p_start_date: startParam,
        p_end_date: endParam,
        p_cursor_date: cursor?.date ?? null,
        p_cursor_priority: cursor?.sourcePriority ?? null,
        p_cursor_source_id: cursor?.sourceId ?? null,
        p_limit: limit,
      });

      if (!error && data && typeof data === 'object') {
        const payload = data as {
          entries?: (SmartSearchEntry & { sourcePriority?: number; sourceId?: string })[];
          hasMore?: boolean;
          matchingCount?: number;
          totalAmount?: number;
        };
        const entries = Array.isArray(payload.entries) ? payload.entries : [];
        const hasMore = Boolean(payload.hasMore);
        const matchingCount = Number(payload.matchingCount ?? entries.length);
        const totalAmount = Number(payload.totalAmount ?? 0);
        const last = entries[entries.length - 1];
        const nextCursor: ReportsLedgerCursor | null =
          hasMore && last
            ? {
                date: last.date,
                sourcePriority: resolveReportEntryPriority(last),
                sourceId: resolveReportEntrySourceId(last),
              }
            : null;

        if (userId && !cursor && !trimmedQuery) {
          await offlineStorage.set(
            userId,
            page1CacheKey,
            { entries, matchingCount, totalAmount, hasMore },
            undefined,
            { coverage: hasMore ? 'partial_page' : 'full', totalCount: matchingCount },
          );
        }

        return {
          entries,
          nextCursor,
          hasMore,
          matchingCount,
          totalAmount,
          isCached: false,
          isPartialCache: false,
          usedServerPagination: true,
        };
      }
    } catch {
      // Fall back to full-table client path for older DBs or transient RPC failures
    }
  }

  // Fallback path (offline, pending local mutations, or older DB without 028 RPC)
  try {
    const [expensesRes, materialsRes, laborRes] = await Promise.all([
      fetchReportExpenses({ userId, siteId: resolvedSiteId, activeSiteIds, dateRange, forceRefresh }),
      fetchReportMaterials({ userId, siteId: resolvedSiteId, activeSiteIds, dateRange, forceRefresh }),
      fetchReportAllLaborRows({
        userId,
        siteId: resolvedSiteId,
        activeSiteIds,
        dateRange,
        forceRefresh,
      }),
    ]);

    const effectiveDateRange: ReportDateRange = dateRange ?? {
      start: '',
      end: '',
      isAllTime: true,
    };

    const fullResult = buildSmartSearchResults({
      sites,
      ownerId: userId,
      selectedSiteId: resolvedSiteId ?? 'all',
      dateRange: effectiveDateRange,
      searchQuery: trimmedQuery,
      expenses: expensesRes.data,
      materials: materialsRes.data,
      laborRows: laborRes.data,
    });

    let startIndex = 0;
    if (cursor) {
      const idx = fullResult.entries.findIndex(
        (item) =>
          item.date === cursor.date &&
          resolveReportEntryPriority(item) === cursor.sourcePriority &&
          resolveReportEntrySourceId(item) === cursor.sourceId,
      );
      startIndex = idx >= 0 ? idx + 1 : 0;
    }

    const pageEntries = fullResult.entries.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < fullResult.entries.length;
    const last = pageEntries[pageEntries.length - 1];

    return {
      entries: pageEntries,
      nextCursor:
        hasMore && last
          ? {
              date: last.date,
              sourcePriority: resolveReportEntryPriority(last),
              sourceId: resolveReportEntrySourceId(last),
            }
          : null,
      hasMore,
      matchingCount: fullResult.matchingCount,
      totalAmount: fullResult.totalAmount,
      isCached: Boolean(expensesRes.isCached || materialsRes.isCached || laborRes.isCached),
      isPartialCache: false,
      usedServerPagination: false,
    };
  } catch (err) {
    if (userId && !cursor) {
      const cached = await offlineStorage.get<{
        entries: SmartSearchEntry[];
        matchingCount: number;
        totalAmount: number;
        hasMore: boolean;
      }>(userId, page1CacheKey);
      if (cached?.data) {
        const q = trimmedQuery.toLowerCase();
        const scoped = cached.data.entries.filter((e) => {
          if (e.ownerId && e.ownerId !== userId) return false;
          if (resolvedSiteId && e.siteId !== resolvedSiteId) return false;
          if (activeSiteIds && !activeSiteIds.has(e.siteId)) return false;
          return true;
        });
        const filtered = q
          ? scoped.filter(
              (e) =>
                e.description.toLowerCase().includes(q) ||
                (e.sellerName ?? '').toLowerCase().includes(q) ||
                e.siteName.toLowerCase().includes(q),
            )
          : scoped;
        const wasScopeFiltered = scoped.length !== cached.data.entries.length;
        return {
          entries: filtered,
          nextCursor: null,
          hasMore: false,
          matchingCount: q || wasScopeFiltered ? filtered.length : cached.data.matchingCount,
          totalAmount:
            q || wasScopeFiltered
              ? filtered.reduce((acc, item) => acc + item.amount, 0)
              : cached.data.totalAmount,
          isCached: true,
          isPartialCache: cached.coverage === 'partial_page' || Boolean(cached.data.hasMore),
          usedServerPagination: false,
        };
      }
    }
    throw err;
  }
}

/**
 * Fetches the complete filtered Reports dataset for export independently of screen pagination.
 */
export async function fetchAllReportsForExport(params: {
  userId?: string;
  sites?: readonly Pick<SiteItem, 'id' | 'name'>[];
  siteId?: string;
  activeSiteIds?: ReadonlySet<string>;
  dateRange?: ReportDateRange;
  searchQuery?: string;
  maxRows?: number;
}): Promise<SmartSearchResult> {
  const maxRows = params.maxRows ?? 50_000;
  const collected: SmartSearchEntry[] = [];
  let cursor: ReportsLedgerCursor | null = null;
  let matchingCount = 0;
  let totalAmount = 0;

  while (true) {
    const page = await fetchReportsLedgerPage({
      ...params,
      cursor,
      limit: 100,
    });
    matchingCount = page.matchingCount;
    totalAmount = page.totalAmount;
    collected.push(...page.entries);

    if (collected.length >= maxRows && page.hasMore) {
      throw new Error(
        `Export exceeds the maximum supported limit of ${maxRows.toLocaleString()} records (${matchingCount.toLocaleString()} matched). Please narrow your date range or search filter and try again.`,
      );
    }
    if (!page.hasMore || !page.nextCursor) {
      break;
    }
    cursor = page.nextCursor;
  }

  return {
    entries: collected,
    matchingCount,
    totalAmount,
  };
}
