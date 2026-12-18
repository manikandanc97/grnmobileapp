import {
  buildUnifiedLedgerEntries,
  computeSiteAccountSummary,
  type SiteAccountSummary,
  type UnifiedLedgerItem,
  type UnifiedLedgerSource,
} from '@/lib/siteAccounts';
import type { MaterialRow, WeeklyLabourSettlementRow } from '@/types/database';
import type { MaterialItem } from '@/types/dashboard';
import { getSettledAdvanceDeductionsMap } from '@/lib/weeklySalaryCalculations';
import { getExpensesWithCache } from './expenses';
import { getMaterialsWithCache } from './materials';
import { getSiteLaborHistory } from './siteLabor';
import { getCashTransactionsWithCache } from './cashBook';
import { getWeeklyLabourSettlements } from './weeklySalary';
import { supabase } from '@/lib/supabase';
import { networkStatus } from './networkStatus';
import { offlineQueue } from './offlineQueue';
import { offlineStorage } from './offlineStorage';
import { getWithShortTtl } from '@/lib/requestCache';
import { resolveUserId } from '@/lib/supabaseHelpers';
import {
  computeFilteredLedgerSummary,
  filterAccountsLedgerEntries,
  filterSiteAccountLedgerEntries,
  resolveLedgerDateRangeBounds,
  type FilteredLedgerSummary,
  type LedgerDateRangeFilter,
  type LedgerTransactionTypeFilter,
} from '@/lib/siteAccountsLedger';

export interface SiteAccountLedgerResult {
  siteId: string;
  entries: UnifiedLedgerItem[];
  summary: SiteAccountSummary;
  settlements: WeeklyLabourSettlementRow[];
  allocatedAdvanceIds: string[];
  isCached: boolean;
  cachedAt: string | null;
}

export interface SiteAccountSummaryResult {
  siteId: string;
  summary: SiteAccountSummary;
  isCached: boolean;
  cachedAt: string | null;
}

export interface SiteAccountLedgerCursor {
  date: string;
  sourcePriority: number;
  sourceId: string;
}

export interface SiteAccountLedgerPageResult {
  siteId: string;
  entries: UnifiedLedgerItem[];
  nextCursor: SiteAccountLedgerCursor | null;
  hasMore: boolean;
  matchingCount: number;
  filteredSummary: FilteredLedgerSummary;
  summary: SiteAccountSummary | null;
  settlements: WeeklyLabourSettlementRow[];
  allocatedAdvanceIds: string[];
  isCached: boolean;
  isPartialCache: boolean;
  cachedAt: string | null;
  usedServerPagination: boolean;
}

const SOURCE_PRIORITY_BY_SOURCE: Record<UnifiedLedgerSource, number> = {
  expenses: 1,
  site_cash_transactions: 2,
  materials: 3,
  site_labor_daily: 4,
};

function toMaterialRow(item: MaterialItem, ownerId: string): MaterialRow {
  return {
    id: item.id,
    owner_id: ownerId,
    site_id: item.siteId,
    name: item.name,
    category: item.category,
    quantity: item.quantity,
    unit: item.unit,
    status: item.status,
    used: item.used,
    received: item.received,
    unit_price: item.unitPrice,
    total_cost: item.totalCost,
    supplier: item.supplier ?? null,
    remarks: item.remarks ?? null,
    purchase_date: item.purchaseDate ?? null,
    last_updated: item.createdAt ?? '',
    created_at: item.createdAt ?? '',
    updated_at: item.createdAt ?? '',
    deleted_at: null,
  };
}

export function buildLedgerCursorFromItem(
  item: UnifiedLedgerItem & { sourcePriority?: number },
): SiteAccountLedgerCursor {
  return {
    date: item.date,
    sourcePriority:
      typeof item.sourcePriority === 'number'
        ? item.sourcePriority
        : SOURCE_PRIORITY_BY_SOURCE[item.source] ?? 1,
    sourceId: item.sourceId,
  };
}

async function hasPendingLocalMutationsForSite(userId: string | undefined, siteId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const queue = await offlineQueue.getQueue(userId);
    return queue.some(
      (op) =>
        (op.status === 'pending' || op.status === 'syncing') &&
        (op.entity_type === 'expenses' ||
          op.entity_type === 'materials' ||
          op.entity_type === 'site_cash' ||
          op.entity_type === 'site_labor') &&
        (op.payload?.site_id === siteId || op.parent_id === siteId),
    );
  } catch {
    return false;
  }
}

/**
 * Fetches the site-scoped chronological unified ledger (expenses + read-only legacy
 * materials, daily labour wages, and cash transactions) and computes financial summaries.
 */
export async function getSiteAccountLedger(params: {
  siteId: string;
  userId?: string;
  forceRefresh?: boolean;
}): Promise<SiteAccountLedgerResult> {
  const siteId = (params.siteId ?? '').trim();
  if (!siteId) {
    throw new Error('siteId is required to fetch site account ledger.');
  }

  const [expensesRes, materialsRes, laborRows, cashRes, settlements] = await Promise.all([
    getExpensesWithCache(siteId, params.userId, params.forceRefresh),
    getMaterialsWithCache(siteId, params.userId, params.forceRefresh),
    getSiteLaborHistory(siteId, undefined, undefined, params.userId),
    getCashTransactionsWithCache(siteId, undefined, params.userId, params.forceRefresh),
    getWeeklyLabourSettlements(siteId, params.userId).catch(
      () => [] as WeeklyLabourSettlementRow[],
    ),
  ]);

  const deductedAdvanceMap = getSettledAdvanceDeductionsMap(settlements, siteId);
  const allocatedAdvanceIds: string[] = [];
  for (const [expenseId, deductedPaise] of deductedAdvanceMap.entries()) {
    if (deductedPaise > 0) {
      allocatedAdvanceIds.push(expenseId);
    }
  }

  const resolvedOwnerId =
    expensesRes.data[0]?.owner_id ??
    laborRows[0]?.owner_id ??
    cashRes.data[0]?.owner_id ??
    params.userId ??
    '';

  const materialRows: MaterialRow[] = materialsRes.data.map((item) =>
    toMaterialRow(item, resolvedOwnerId),
  );

  const entries = buildUnifiedLedgerEntries({
    siteId,
    expenses: expensesRes.data,
    materials: materialRows,
    laborRows,
    cashTransactions: cashRes.data,
  });

  const summary = computeSiteAccountSummary({
    siteId,
    expenses: expensesRes.data,
    materials: materialRows,
    laborRows,
    cashTransactions: cashRes.data,
  });

  const cachedTimestamps = [
    expensesRes.cachedAt,
    materialsRes.cachedAt,
    cashRes.cachedAt,
  ].filter((ts): ts is string => Boolean(ts));

  return {
    siteId,
    entries,
    summary,
    settlements,
    allocatedAdvanceIds,
    isCached: Boolean(expensesRes.isCached || materialsRes.isCached || cashRes.isCached),
    cachedAt: cachedTimestamps[0] ?? null,
  };
}

/**
 * Lightweight site account summary fetch (used by Overview tab before Accounts tab is visited).
 * Reuses short-TTL cache and deduplicates concurrent requests with getSiteAccountLedgerPage.
 */
export async function getSiteAccountSummary(params: {
  siteId: string;
  userId?: string;
  forceRefresh?: boolean;
}): Promise<SiteAccountSummaryResult> {
  const siteId = (params.siteId ?? '').trim();
  if (!siteId) {
    throw new Error('siteId is required to fetch site account summary.');
  }

  const currentUserId = await resolveUserId(params.userId);
  const effectiveUserId = currentUserId || params.userId;
  const isConnected = networkStatus.getNetworkState().isConnected;
  const rpcFn = (supabase as unknown as {
    rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  }).rpc;
  const hasPendingLocal = await hasPendingLocalMutationsForSite(effectiveUserId, siteId);

  if (isConnected && typeof rpcFn === 'function' && !hasPendingLocal) {
    try {
      const summary = await getWithShortTtl(
        currentUserId,
        `site_accounts_summary_${siteId}`,
        10_000,
        async () => {
          const summaryRes = await rpcFn.call(supabase, 'get_site_account_summary', {
            p_site_id: siteId,
          });
          if (summaryRes.error || !summaryRes.data || typeof summaryRes.data !== 'object') {
            throw summaryRes.error || new Error('get_site_account_summary unavailable');
          }
          const result = summaryRes.data as SiteAccountSummary;
          if (effectiveUserId) {
            await offlineStorage.set(effectiveUserId, `accounts_summary_${siteId}`, result);
          }
          return result;
        },
        Boolean(params.forceRefresh),
      );

      return {
        siteId,
        summary,
        isCached: false,
        cachedAt: null,
      };
    } catch {
      // Fall back to full-ledger or offline summary cache
    }
  }

  try {
    const full = await getSiteAccountLedger({
      siteId,
      userId: effectiveUserId,
      forceRefresh: params.forceRefresh,
    });
    return {
      siteId,
      summary: full.summary,
      isCached: full.isCached,
      cachedAt: full.cachedAt,
    };
  } catch (err) {
    if (effectiveUserId) {
      const summaryCache = await offlineStorage.get<SiteAccountSummary>(
        effectiveUserId,
        `accounts_summary_${siteId}`,
      );
      if (summaryCache?.data) {
        return {
          siteId,
          summary: summaryCache.data,
          isCached: true,
          cachedAt: summaryCache.cachedAt,
        };
      }
    }
    throw err;
  }
}

/**
 * Cursor-paginated, server-filtered Site Account ledger retrieval.
 * Falls back to full-cache `getSiteAccountLedger` when offline, when pending local
 * mutations exist for the site, or when the server RPCs are unavailable.
 */
export async function getSiteAccountLedgerPage(params: {
  siteId: string;
  userId?: string;
  searchQuery?: string;
  transactionType?: LedgerTransactionTypeFilter;
  dateRange?: LedgerDateRangeFilter;
  customStartDate?: string | null;
  customEndDate?: string | null;
  cursor?: SiteAccountLedgerCursor | null;
  limit?: number;
  includeSummary?: boolean;
  forceRefresh?: boolean;
}): Promise<SiteAccountLedgerPageResult> {
  const siteId = (params.siteId ?? '').trim();
  if (!siteId) {
    throw new Error('siteId is required to fetch site account ledger.');
  }

  const limit = Number.isFinite(params.limit) && (params.limit ?? 0) > 0 ? Math.min(100, Math.floor(params.limit!)) : 25;
  const searchQuery = params.searchQuery?.trim() ?? '';
  const transactionType: LedgerTransactionTypeFilter = params.transactionType ?? 'all';
  const dateRange: LedgerDateRangeFilter = params.dateRange ?? 'all';
  const customStartDate = params.customStartDate ?? null;
  const customEndDate = params.customEndDate ?? null;
  const includeSummary = params.includeSummary ?? !params.cursor;
  const isConnected = networkStatus.getNetworkState().isConnected;
  const rpcFn = (supabase as unknown as {
    rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  }).rpc;

  const currentUserId = await resolveUserId(params.userId);
  const effectiveUserId = currentUserId || params.userId;
  const hasPendingLocal = await hasPendingLocalMutationsForSite(effectiveUserId, siteId);

  if (isConnected && typeof rpcFn === 'function' && !hasPendingLocal) {
    try {
      const { startDate, endDate } = resolveLedgerDateRangeBounds(
        dateRange,
        customStartDate,
        customEndDate,
      );

      const pageCacheKey = [
        'site_accounts_page',
        siteId,
        searchQuery || 'all',
        transactionType,
        dateRange,
        startDate || 'none',
        endDate || 'none',
        params.cursor?.date || 'start',
        params.cursor?.sourcePriority ?? 'none',
        params.cursor?.sourceId || 'none',
        limit,
      ].join('_');

      const pagePromise = getWithShortTtl(
        currentUserId,
        pageCacheKey,
        10_000,
        () =>
          rpcFn.call(supabase, 'get_site_account_ledger_page', {
            p_site_id: siteId,
            p_search_query: searchQuery || null,
            p_transaction_type: transactionType,
            p_start_date: startDate,
            p_end_date: endDate,
            p_cursor_date: params.cursor?.date ?? null,
            p_cursor_priority: params.cursor?.sourcePriority ?? null,
            p_cursor_source_id: params.cursor?.sourceId ?? null,
            p_limit: limit,
          }),
        Boolean(params.forceRefresh),
      );

      const summaryPromise = includeSummary
        ? getSiteAccountSummary({
            siteId,
            userId: effectiveUserId,
            forceRefresh: params.forceRefresh,
          })
        : Promise.resolve(null);

      const settlementsPromise = includeSummary
        ? getWeeklyLabourSettlements(siteId, effectiveUserId).catch(
            () => [] as WeeklyLabourSettlementRow[],
          )
        : Promise.resolve([] as WeeklyLabourSettlementRow[]);

      const [pageRes, summaryResult, settlements] = await Promise.all([
        pagePromise,
        summaryPromise,
        settlementsPromise,
      ]);

      if (!pageRes.error && pageRes.data && typeof pageRes.data === 'object') {
        const payload = pageRes.data as {
          entries?: UnifiedLedgerItem[];
          hasMore?: boolean;
          matchingCount?: number;
          filteredSummary?: FilteredLedgerSummary;
        };
        const entries = Array.isArray(payload.entries) ? payload.entries : [];
        const hasMore = Boolean(payload.hasMore);
        const matchingCount = Number(payload.matchingCount ?? entries.length);
        const filteredSummary: FilteredLedgerSummary = payload.filteredSummary ?? {
          matchingCount,
          paymentIn: 0,
          paymentOut: 0,
          balance: 0,
          expensesTotal: 0,
          quantityTotalsByUnit: [],
        };

        const summary: SiteAccountSummary | null = includeSummary
          ? (summaryResult?.summary ?? null)
          : null;

        const deductedAdvanceMap = getSettledAdvanceDeductionsMap(settlements, siteId);
        const allocatedAdvanceIds: string[] = [];
        for (const [expenseId, deductedPaise] of deductedAdvanceMap.entries()) {
          if (deductedPaise > 0) allocatedAdvanceIds.push(expenseId);
        }

        const lastItem = entries[entries.length - 1];
        const nextCursor = hasMore && lastItem ? buildLedgerCursorFromItem(lastItem) : null;

        // Cache page-1 unfiltered snapshot explicitly as partial_page (never overwrites full cache)
        if (
          params.userId &&
          !params.cursor &&
          !searchQuery &&
          transactionType === 'all' &&
          dateRange === 'all'
        ) {
          await offlineStorage.set(
            params.userId,
            `accounts_ledger_page1_${siteId}`,
            {
              entries,
              filteredSummary,
              matchingCount,
              hasMore,
              nextCursor,
              settlements,
              allocatedAdvanceIds,
            },
            undefined,
            { coverage: hasMore ? 'partial_page' : 'full', totalCount: matchingCount },
          );
          if (summary) {
            await offlineStorage.set(params.userId, `accounts_summary_${siteId}`, summary);
          }
        }

        return {
          siteId,
          entries,
          nextCursor,
          hasMore,
          matchingCount,
          filteredSummary,
          summary,
          settlements,
          allocatedAdvanceIds,
          isCached: false,
          isPartialCache: false,
          cachedAt: null,
          usedServerPagination: true,
        };
      }
    } catch {
      // Fall back to full-ledger client path for older DBs or transient RPC failures
    }
  }

  // Fallback path (offline, pending local mutations, or older DB without 028 RPCs)
  try {
    const full = await getSiteAccountLedger({
      siteId,
      userId: params.userId,
      forceRefresh: params.forceRefresh,
    });
    const accountEntries = filterAccountsLedgerEntries(full.entries);
    const filtered = filterSiteAccountLedgerEntries(accountEntries, {
      query: searchQuery,
      transactionType,
      dateRange,
      customStartDate,
      customEndDate,
    });
    const filteredSummary = computeFilteredLedgerSummary(filtered);

    let startIndex = 0;
    if (params.cursor) {
      const idx = filtered.findIndex(
        (item) =>
          item.date === params.cursor!.date &&
          (SOURCE_PRIORITY_BY_SOURCE[item.source] ?? 1) === params.cursor!.sourcePriority &&
          item.sourceId === params.cursor!.sourceId,
      );
      startIndex = idx >= 0 ? idx + 1 : 0;
    }

    const pageEntries = filtered.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < filtered.length;
    const lastItem = pageEntries[pageEntries.length - 1];

    return {
      siteId,
      entries: pageEntries,
      nextCursor: hasMore && lastItem ? buildLedgerCursorFromItem(lastItem) : null,
      hasMore,
      matchingCount: filtered.length,
      filteredSummary,
      summary: includeSummary ? full.summary : null,
      settlements: full.settlements,
      allocatedAdvanceIds: full.allocatedAdvanceIds,
      isCached: full.isCached,
      isPartialCache: false,
      cachedAt: full.cachedAt,
      usedServerPagination: false,
    };
  } catch (err) {
    // Last-resort offline partial-page fallback (explicitly marked partial_page)
    if (params.userId && !params.cursor) {
      const [pageCache, summaryCache] = await Promise.all([
        offlineStorage.get<{
          entries: UnifiedLedgerItem[];
          filteredSummary: FilteredLedgerSummary;
          matchingCount: number;
          hasMore: boolean;
        }>(params.userId, `accounts_ledger_page1_${siteId}`),
        offlineStorage.get<SiteAccountSummary>(params.userId, `accounts_summary_${siteId}`),
      ]);
      if (pageCache?.data) {
        let baseEntries = pageCache.data.entries;
        let baseSummary = summaryCache?.data ?? null;
        if (hasPendingLocal) {
          const [cachedExp, queue] = await Promise.all([
            offlineStorage.get<any[]>(params.userId, `expenses_${siteId}`),
            offlineQueue.getQueue(params.userId).catch(() => []),
          ]);
          const pendingCreateIds = new Set(
            queue
              .filter(
                (op) =>
                  op.entity_type === 'expenses' &&
                  op.operation_type === 'create' &&
                  (op.status === 'pending' || op.status === 'syncing') &&
                  (op.payload?.site_id === siteId || op.parent_id === siteId),
              )
              .map((op) => op.entity_id),
          );
          if (pendingCreateIds.size > 0 && Array.isArray(cachedExp?.data) && cachedExp.data.length > 0) {
            const existingIds = new Set(baseEntries.map((e) => e.sourceId));
            const pendingRows = cachedExp.data.filter(
              (row) => row?.id && pendingCreateIds.has(row.id) && !existingIds.has(row.id) && !row.deleted_at,
            );
            const pendingLedger = filterAccountsLedgerEntries(
              buildUnifiedLedgerEntries({
                siteId,
                expenses: pendingRows,
                materials: [],
                laborRows: [],
                cashTransactions: [],
              }),
            );
            if (pendingLedger.length > 0) {
              baseEntries = [...pendingLedger, ...baseEntries];
              if (baseSummary) {
                const delta = computeFilteredLedgerSummary(pendingLedger);
                baseSummary = {
                  ...baseSummary,
                  paymentIn: baseSummary.paymentIn + delta.paymentIn,
                  paymentOut: baseSummary.paymentOut + delta.paymentOut,
                  balance: baseSummary.balance + delta.paymentIn - delta.paymentOut,
                };
              }
            }
          }
        }
        const filtered = filterSiteAccountLedgerEntries(baseEntries, {
          query: searchQuery,
          transactionType,
          dateRange,
          customStartDate,
          customEndDate,
        });
        const filteredSummary = computeFilteredLedgerSummary(filtered);
        return {
          siteId,
          entries: filtered,
          nextCursor: null,
          hasMore: false,
          matchingCount: filtered.length,
          filteredSummary,
          summary: baseSummary,
          settlements: [],
          allocatedAdvanceIds: [],
          isCached: true,
          isPartialCache: pageCache.coverage === 'partial_page' || Boolean(pageCache.data.hasMore),
          cachedAt: pageCache.cachedAt,
          usedServerPagination: false,
        };
      }
    }
    throw err;
  }
}
