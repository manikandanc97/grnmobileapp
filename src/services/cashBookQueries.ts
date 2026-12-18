import { supabase } from '@/lib/supabase';
import { formatDatabaseError } from '@/lib/errorHandler';
import { dataSync } from '@/lib/dataSync';
import {
  fetchAllSupabasePages,
  getMutationEpoch,
  getWithShortTtl,
} from '@/lib/requestCache';
import { offlineStorage } from './offlineStorage';
import { offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';
import { buildPostgrestIlikeOrFilter } from '@/lib/searchFilter';
import { resolveUserId as resolveSupabaseUserId } from '@/lib/supabaseHelpers';
import {
  type CashBookSummary,
  type CashTransactionInsert,
  type CashTransactionRow,
  type CashTransactionsFetchResult,
  type CashTransactionUpdate,
  computeCashBookSummaryFromRows,
  computeRunningBalance,
  filterCashRowsLocally,
  type TransactionType,
} from '@/lib/cashBookCalculations';

export {
  type CashBookSummary,
  type CashTransactionInsert,
  type CashTransactionRow,
  type CashTransactionsFetchResult,
  type CashTransactionUpdate,
  computeCashBookSummaryFromRows,
  computeRunningBalance,
  type TransactionType,
};

export const CASH_TX_COLUMNS =
  'id, owner_id, site_id, transaction_date, transaction_type, particulars, amount, created_at, updated_at';

export interface CashTransactionsPageResult {
  items: CashTransactionRow[];
  nextCursor: { transactionDate: string; createdAt: string; id: string } | null;
  hasMore: boolean;
}

async function resolveUserId(userId?: string): Promise<string> {
  return resolveSupabaseUserId(userId, { fallbackOnError: true });
}

/**
 * Fetch all non-deleted cash transactions for a site with offline caching
 */
export async function getCashTransactionsWithCache(
  siteId: string,
  options?: {
    fromDate?: string;
    toDate?: string;
    searchQuery?: string;
    transactionType?: TransactionType;
  },
  userId?: string,
  forceRefresh = false,
): Promise<CashTransactionsFetchResult> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `cash_tx_${siteId}_${options?.fromDate || 'all'}_${options?.toDate || 'all'}_${options?.transactionType || 'all'}`;
  const allKey = `cash_tx_${siteId}_all_all_all`;
  if (forceRefresh) {
    await networkStatus.refresh();
  }
  const isConnected = networkStatus.getNetworkState().isConnected;

  const readCacheFallback = async (): Promise<CashTransactionsFetchResult | null> => {
    if (!currentUserId) return null;
    const pendingDeletes = offlineQueue.getPendingDeleteIds
      ? await offlineQueue.getPendingDeleteIds(currentUserId, 'site_cash')
      : new Set<string>();
    const cached = await offlineStorage.get<CashTransactionRow[]>(currentUserId, cacheKey);
    if (cached && cached.data) {
      return {
        data: filterCashRowsLocally(cached.data, options, pendingDeletes),
        isCached: true,
        cachedAt: cached.cachedAt,
        isPartialCache: Boolean(cached.isTruncated),
        totalCount: cached.totalCount,
      };
    }
    const allCached = await offlineStorage.get<CashTransactionRow[]>(currentUserId, allKey);
    if (allCached && allCached.data) {
      return {
        data: filterCashRowsLocally(allCached.data, options, pendingDeletes),
        isCached: true,
        cachedAt: allCached.cachedAt,
        isPartialCache: Boolean(allCached.isTruncated),
        totalCount: allCached.totalCount,
      };
    }
    return null;
  };

  if (isConnected) {
    const ttlKey = `${cacheKey}_${options?.searchQuery || ''}`;
    return getWithShortTtl(
      currentUserId,
      ttlKey,
      10_000,
      async () => {
        try {
          const startEpoch = getMutationEpoch(currentUserId, 'site_cash');
          let data = await getCashTransactions(siteId, options);
          networkStatus.confirmSupabaseReachable?.();
          if (currentUserId) {
            const pendingDeletes = offlineQueue.getPendingDeleteIds
              ? await offlineQueue.getPendingDeleteIds(currentUserId, 'site_cash')
              : new Set<string>();
            if (pendingDeletes.size > 0) {
              data = data.filter((t) => !pendingDeletes.has(t.id));
            }
            if (!options?.searchQuery && getMutationEpoch(currentUserId, 'site_cash') === startEpoch) {
              await offlineStorage.set(currentUserId, cacheKey, data);
              if (!options?.fromDate && !options?.toDate && !options?.transactionType) {
                await offlineStorage.set(
                  currentUserId,
                  `cash_summary_${siteId}`,
                  computeCashBookSummaryFromRows(data),
                );
              }
            }
          }
          return { data, isCached: false, cachedAt: null };
        } catch (err) {
          if (__DEV__) {
            console.warn('[cashBook] Remote fetch failed, trying cache:', err);
          }
          const fallback = await readCacheFallback();
          if (fallback) return fallback;
          throw new Error(formatDatabaseError(err, 'Failed to fetch cash transactions.'));
        }
      },
      forceRefresh || dataSync.isStale('site_cash'),
    );
  }

  const offlineFallback = await readCacheFallback();
  if (offlineFallback) return offlineFallback;

  throw new Error('No offline cash records available for this site. Connect to internet to download.');
}

/**
 * Fetch a deterministic cursor-paginated page of cash transactions for a site,
 * reconciled with pending offline operations.
 */
export async function getCashTransactionsPage(params: {
  siteId: string;
  userId?: string;
  fromDate?: string;
  toDate?: string;
  transactionType?: TransactionType;
  searchQuery?: string;
  cursorDate?: string;
  cursorCreatedAt?: string;
  cursorId?: string;
  limit?: number;
}): Promise<CashTransactionsPageResult> {
  const currentUserId = await resolveUserId(params.userId);
  const pageSize = Math.max(1, Math.min(params.limit ?? 20, 100));

  let query = supabase
    .from('site_cash_transactions')
    .select(CASH_TX_COLUMNS)
    .eq('site_id', params.siteId)
    .order('transaction_date', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(pageSize + 1);

  if (params.fromDate) query = query.gte('transaction_date', params.fromDate);
  if (params.toDate) query = query.lte('transaction_date', params.toDate);
  if (params.transactionType) query = query.eq('transaction_type', params.transactionType);
  const orSearch = buildPostgrestIlikeOrFilter(['particulars'], params.searchQuery ?? '');
  if (orSearch) {
    query = query.or(orSearch);
  }
  if (params.cursorDate && params.cursorCreatedAt && params.cursorId) {
    query = query.or(
      `transaction_date.lt.${params.cursorDate},and(transaction_date.eq.${params.cursorDate},created_at.lt.${params.cursorCreatedAt}),and(transaction_date.eq.${params.cursorDate},created_at.eq.${params.cursorCreatedAt},id.lt.${params.cursorId})`,
    );
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to fetch cash transactions page.'));
  }

  let items = (data ?? []) as CashTransactionRow[];
  const hasMore = items.length > pageSize;
  items = hasMore ? items.slice(0, pageSize) : items;

  if (currentUserId) {
    const pendingDeletes = offlineQueue.getPendingDeleteIds
      ? await offlineQueue.getPendingDeleteIds(currentUserId, 'site_cash')
      : new Set<string>();
    if (pendingDeletes.size > 0) {
      items = items.filter((t) => !pendingDeletes.has(t.id));
    }
    if (!params.cursorDate && typeof offlineQueue.getQueue === 'function') {
      const queue = await offlineQueue.getQueue(currentUserId);
      const pendingCreates = queue
        .filter(
          (op) =>
            op.entity_type === 'site_cash' &&
            op.operation_type === 'create' &&
            op.parent_id === params.siteId,
        )
        .map((op) => ({
          id: op.entity_id,
          owner_id: op.owner_id,
          site_id: params.siteId,
          transaction_date: op.payload.transaction_date,
          transaction_type: op.payload.transaction_type,
          particulars: op.payload.particulars,
          amount: op.payload.amount,
          created_at: op.created_at,
          updated_at: op.created_at,
        })) as CashTransactionRow[];
      const seenIds = new Set(items.map((t) => t.id));
      items = [...pendingCreates.filter((c) => !seenIds.has(c.id)), ...items];
    }
  }

  const last = items[items.length - 1];
  return {
    items,
    hasMore,
    nextCursor:
      hasMore && last
        ? { transactionDate: last.transaction_date, createdAt: last.created_at, id: last.id }
        : null,
  };
}

export async function getCashTransactions(
  siteId: string,
  options?: {
    fromDate?: string;
    toDate?: string;
    searchQuery?: string;
    transactionType?: TransactionType;
  },
): Promise<CashTransactionRow[]> {
  let result: CashTransactionRow[];
  try {
    result = await fetchAllSupabasePages<CashTransactionRow>(() => {
      let query = supabase
        .from('site_cash_transactions')
        .select(CASH_TX_COLUMNS)
        .eq('site_id', siteId)
        .order('transaction_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });

      if (options?.fromDate) {
        query = query.gte('transaction_date', options.fromDate);
      }
      if (options?.toDate) {
        query = query.lte('transaction_date', options.toDate);
      }
      if (options?.transactionType) {
        query = query.eq('transaction_type', options.transactionType);
      }
      return query;
    });
  } catch (error) {
    throw new Error(formatDatabaseError(error, 'Failed to fetch cash transactions.'));
  }

  if (options?.searchQuery && options.searchQuery.trim()) {
    const q = options.searchQuery.trim().toLowerCase();
    result = result.filter((t) => t.particulars.toLowerCase().includes(q));
  }

  return result;
}

/**
 * Compute Cash Book summary (totalInward, totalOutward, cashOnHand)
 * from all transactions for a site. RLS ensures account isolation.
 */
export async function getCashBookSummary(siteId: string): Promise<CashBookSummary> {
  const rpcClient = supabase as unknown as {
    rpc?: (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{
      data: { total_inward: number; total_outward: number; cash_on_hand: number }[] | null;
      error: { code?: string; message?: string } | null;
    }>;
  };
  if (typeof rpcClient.rpc === 'function') {
    const { data: rpcData, error: rpcError } = await rpcClient.rpc('get_site_cash_summary', {
      p_site_id: siteId,
    });
    if (!rpcError && Array.isArray(rpcData) && rpcData[0]) {
      return {
        totalInward: Number(rpcData[0].total_inward || 0),
        totalOutward: Number(rpcData[0].total_outward || 0),
        cashOnHand: Number(rpcData[0].cash_on_hand || 0),
      };
    }
  }

  let rows: Pick<CashTransactionRow, 'transaction_type' | 'amount'>[];
  try {
    rows = await fetchAllSupabasePages<Pick<CashTransactionRow, 'transaction_type' | 'amount'>>(() =>
      supabase
        .from('site_cash_transactions')
        .select('transaction_type, amount')
        .eq('site_id', siteId)
        .order('id', { ascending: true }),
    );
  } catch (error) {
    throw new Error(formatDatabaseError(error, 'Failed to compute cash book summary.'));
  }

  return computeCashBookSummaryFromRows(rows);
}
