import { supabase } from '@/lib/supabase';
import { Database } from '@/types/database';
import { formatDatabaseError } from './sites';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, fetchAllSupabasePages, getMutationEpoch, getWithShortTtl, invalidateRequestCache } from '@/lib/requestCache';

import { createNotification } from './notifications';
import { offlineStorage } from './offlineStorage';
import { offlineQueue, generateUUID } from './offlineQueue';
import { networkStatus } from './networkStatus';
import { fromPaise, toPaise } from '@/lib/finance';

function buildIlikeOr(columns: string[], rawQuery: string): string | null {
  const safe = rawQuery.trim().replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!safe) return null;
  return columns.map((col) => `${col}.ilike.%${safe}%`).join(',');
}

async function resolveUserId(userId?: string): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession();
    const sessionUserId = data.session?.user?.id || '';
    if (userId && sessionUserId && userId !== sessionUserId) {
      return '';
    }
    return sessionUserId || userId || '';
  } catch {
    return userId || '';
  }
}

async function verifyAuthenticatedUser(userId?: string): Promise<string> {
  let sessionUserId = '';
  try {
    const { data } = await supabase.auth.getSession();
    sessionUserId = data.session?.user?.id || '';
  } catch {
    sessionUserId = '';
  }
  if (userId && sessionUserId && userId !== sessionUserId) {
    throw new Error('Authentication mismatch: active session does not match user.');
  }
  const resolved = sessionUserId || userId || '';
  if (!resolved) {
    throw new Error('You must be signed in to manage cash transactions.');
  }
  return resolved;
}

export type CashTransactionRow = Database['public']['Tables']['site_cash_transactions']['Row'];
export type CashTransactionInsert = Database['public']['Tables']['site_cash_transactions']['Insert'];
export type CashTransactionUpdate = Database['public']['Tables']['site_cash_transactions']['Update'];

export type TransactionType = 'INWARD' | 'OUTWARD';

export interface CashBookSummary {
  totalInward: number;
  totalOutward: number;
  cashOnHand: number;
}

export interface CashBookPeriodSummary extends CashBookSummary {
  openingBalance: number;
  closingBalance: number;
  periodInward: number;
  periodOutward: number;
}

export interface CashTransactionsFetchResult {
  data: CashTransactionRow[];
  isCached: boolean;
  cachedAt: string | null;
  isPartialCache?: boolean;
  totalCount?: number;
}

export interface CashBookSummaryFetchResult {
  data: CashBookSummary;
  isCached: boolean;
  cachedAt: string | null;
}

/**
 * Returns today's date as a YYYY-MM-DD string in Asia/Kolkata timezone.
 * Never uses toISOString() to avoid UTC offset shifting business dates.
 */
export function getTodayLocalDate(): string {
  const now = new Date();
  // Use Intl for IST-safe local date parts
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  // en-CA format is already YYYY-MM-DD
  return parts;
}

/**
 * Formats a YYYY-MM-DD date string into a human-readable display string.
 * e.g. "2026-10-06" → "06 Oct 2026"
 */
export function formatDisplayDate(dateStr: string): string {
  if (!dateStr) return '';
  // Parse as local date (treat as IST, avoid UTC midnight shift)
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(year, month - 1, day);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function computeCashBookSummaryFromRows(
  rows: Pick<CashTransactionRow, 'transaction_type' | 'amount'>[],
): CashBookSummary {
  let inwardPaise = 0;
  let outwardPaise = 0;
  for (const row of rows) {
    const amtPaise = toPaise(row.amount);
    if (row.transaction_type === 'INWARD') {
      inwardPaise += amtPaise;
    } else if (row.transaction_type === 'OUTWARD') {
      outwardPaise += amtPaise;
    }
  }
  return {
    totalInward: fromPaise(inwardPaise),
    totalOutward: fromPaise(outwardPaise),
    cashOnHand: fromPaise(inwardPaise - outwardPaise),
  };
}

async function updateCashSiteCaches(
  userId: string,
  siteId: string,
  updater: (rows: CashTransactionRow[]) => CashTransactionRow[],
): Promise<void> {
  if (!userId || !siteId) return;
  const allKey = `cash_tx_${siteId}_all_all_all`;
  const cached = await offlineStorage.get<CashTransactionRow[]>(userId, allKey);
  const nextRows = updater(Array.isArray(cached?.data) ? cached.data : []);
  await offlineStorage.set(userId, allKey, nextRows);
  await offlineStorage.set(userId, `cash_summary_${siteId}`, computeCashBookSummaryFromRows(nextRows));
  await offlineStorage.removeByPrefix?.(userId, `cash_tx_${siteId}_`, [allKey]);
  invalidateRequestCache(`cash_tx_${siteId}`, userId);
  invalidateRequestCache(`cash_summary_${siteId}`, userId);
}

async function findCashSiteIdInCache(userId: string, txId: string): Promise<string | undefined> {
  if (!userId || !txId) return undefined;
  const sitesCached = await offlineStorage.get<{ id: string }[]>(userId, 'sites_list');
  const siteIds = Array.isArray(sitesCached?.data) ? sitesCached.data.map((s) => s.id) : [];
  for (const sid of siteIds) {
    const cached = await offlineStorage.get<CashTransactionRow[]>(userId, `cash_tx_${sid}_all_all_all`);
    if (cached?.data?.some((t) => t.id === txId)) {
      return sid;
    }
  }
  return undefined;
}

function filterCashRowsLocally(
  rows: CashTransactionRow[],
  options?: {
    fromDate?: string;
    toDate?: string;
    searchQuery?: string;
    transactionType?: TransactionType;
  },
  pendingDeletes?: Set<string>,
): CashTransactionRow[] {
  let filtered = rows;
  if (pendingDeletes && pendingDeletes.size > 0) {
    filtered = filtered.filter((t) => !pendingDeletes.has(t.id));
  }
  if (options?.fromDate) {
    filtered = filtered.filter((t) => t.transaction_date >= options.fromDate!);
  }
  if (options?.toDate) {
    filtered = filtered.filter((t) => t.transaction_date <= options.toDate!);
  }
  if (options?.transactionType) {
    filtered = filtered.filter((t) => t.transaction_type === options.transactionType);
  }
  if (options?.searchQuery?.trim()) {
    const q = options.searchQuery.trim().toLowerCase();
    filtered = filtered.filter((t) => t.particulars.toLowerCase().includes(q));
  }
  return filtered;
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
          if (currentUserId) {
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
          }
          throw new Error(formatDatabaseError(err, 'Failed to fetch cash transactions.'));
        }
      },
      forceRefresh || dataSync.isStale('site_cash'),
    );
  }

  // Offline
  if (currentUserId) {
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
  }

  throw new Error('No offline cash records available for this site. Connect to internet to download.');
}

/**
 * Compute Cash Book summary with offline cache fallback
 */
export async function getCashBookSummaryWithCache(
  siteId: string,
  userId?: string,
  forceRefresh = false,
): Promise<CashBookSummaryFetchResult> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `cash_summary_${siteId}`;
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    return getWithShortTtl(
      currentUserId,
      cacheKey,
      10_000,
      async () => {
        try {
          const summary = await getCashBookSummary(siteId);
          if (currentUserId) {
            await offlineStorage.set(currentUserId, cacheKey, summary);
          }
          return { data: summary, isCached: false, cachedAt: null };
        } catch (err) {
          if (__DEV__) {
            console.warn('[cashBook] Remote summary failed, trying cache:', err);
          }
          if (currentUserId) {
            const cached = await offlineStorage.get<CashBookSummary>(currentUserId, cacheKey);
            if (cached && cached.data) {
              return { data: cached.data, isCached: true, cachedAt: cached.cachedAt };
            }
          }
          throw new Error(formatDatabaseError(err, 'Failed to compute cash book summary.'));
        }
      },
      forceRefresh || dataSync.isStale('site_cash'),
    );
  }

  // Offline
  if (currentUserId) {
    const cached = await offlineStorage.get<CashBookSummary>(currentUserId, cacheKey);
    if (cached && cached.data) {
      return { data: cached.data, isCached: true, cachedAt: cached.cachedAt };
    }
  }

  return {
    data: { totalInward: 0, totalOutward: 0, cashOnHand: 0 },
    isCached: true,
    cachedAt: null,
  };
}

/**
 * Fetch all non-deleted cash transactions for a site, ordered by date descending.
 * Optionally filtered by date range.
 */
export const CASH_TX_COLUMNS =
  'id, owner_id, site_id, transaction_date, transaction_type, particulars, amount, created_at, updated_at';

export interface CashTransactionsPageResult {
  items: CashTransactionRow[];
  nextCursor: { transactionDate: string; createdAt: string; id: string } | null;
  hasMore: boolean;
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
  const orSearch = buildIlikeOr(['particulars'], params.searchQuery ?? '');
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

  // Partial-match search on particulars (client-side for simplicity and flexibility)
  if (options?.searchQuery && options.searchQuery.trim()) {
    const q = options.searchQuery.trim().toLowerCase();
    result = result.filter((t) => t.particulars.toLowerCase().includes(q));
  }

  return result;
}

/**
 * Fetch a single cash transaction by ID.
 */
export async function getCashTransactionById(id: string): Promise<CashTransactionRow | null> {
  const { data, error } = await supabase
    .from('site_cash_transactions')
    .select(CASH_TX_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to fetch cash transaction.'));
  }

  return data;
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
    ) => Promise<{ data: { total_inward: number; total_outward: number; cash_on_hand: number }[] | null; error: { code?: string; message?: string } | null }>;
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
        .eq('site_id', siteId),
    );
  } catch (error) {
    throw new Error(formatDatabaseError(error, 'Failed to compute cash book summary.'));
  }

  return computeCashBookSummaryFromRows(rows);
}

/**
 * Compute cash balance as of (before) a specific date.
 * Used for opening balance calculations.
 * Returns total inward minus total outward for transactions BEFORE the given date.
 */
async function getBalanceBeforeDate(siteId: string, date: string): Promise<number> {
  let rows: Pick<CashTransactionRow, 'transaction_type' | 'amount'>[];
  try {
    rows = await fetchAllSupabasePages<Pick<CashTransactionRow, 'transaction_type' | 'amount'>>(() =>
      supabase
        .from('site_cash_transactions')
        .select('transaction_type, amount')
        .eq('site_id', siteId)
        .lt('transaction_date', date),
    );
  } catch (error) {
    throw new Error(formatDatabaseError(error, 'Failed to compute opening balance.'));
  }
  let inwardPaise = 0;
  let outwardPaise = 0;
  for (const r of rows) {
    if (r.transaction_type === 'INWARD') inwardPaise += toPaise(r.amount);
    else if (r.transaction_type === 'OUTWARD') outwardPaise += toPaise(r.amount);
  }

  return fromPaise(inwardPaise - outwardPaise);
}

/**
 * Compute cash book period summary for a date range.
 * Includes opening balance (before fromDate), period movement, and closing balance.
 */
export async function getCashBookPeriodSummary(
  siteId: string,
  fromDate: string,
  toDate: string,
): Promise<CashBookPeriodSummary> {
  const [openingBalance, periodData] = await Promise.all([
    getBalanceBeforeDate(siteId, fromDate),
    supabase
      .from('site_cash_transactions')
      .select('transaction_type, amount')
      .eq('site_id', siteId)
      .gte('transaction_date', fromDate)
      .lte('transaction_date', toDate),
  ]);

  if (periodData.error) {
    throw new Error(formatDatabaseError(periodData.error, 'Failed to compute period summary.'));
  }

  const rows = periodData.data ?? [];
  let periodInwardPaise = 0;
  let periodOutwardPaise = 0;
  for (const r of rows) {
    if (r.transaction_type === 'INWARD') periodInwardPaise += toPaise(r.amount);
    else if (r.transaction_type === 'OUTWARD') periodOutwardPaise += toPaise(r.amount);
  }

  const periodInward = fromPaise(periodInwardPaise);
  const periodOutward = fromPaise(periodOutwardPaise);
  const closingBalance = fromPaise(toPaise(openingBalance) + periodInwardPaise - periodOutwardPaise);

  return {
    openingBalance,
    totalInward: periodInward,
    totalOutward: periodOutward,
    cashOnHand: closingBalance,
    periodInward,
    periodOutward,
    closingBalance,
  };
}

/**
 * Create a new cash transaction with offline queue support and client-generated UUID.
 * owner_id is derived from active session.
 */
export async function createCashTransaction(
  params: Omit<CashTransactionInsert, 'owner_id' | 'id'> & { id?: string },
  userId?: string,
): Promise<CashTransactionRow> {
  const amt = Number(params.amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    throw new Error('Cash transaction amount must be a valid number greater than 0.');
  }
  const currentUserId = await verifyAuthenticatedUser(userId);
  const isConnected = networkStatus.getNetworkState().isConnected;
  const { id: providedId, ...restParams } = params;
  const clientUUID = providedId?.trim() || generateUUID();

  if (!isConnected) {
    bumpMutationEpoch(currentUserId, 'site_cash');
    const localRecord: CashTransactionRow = {
      id: clientUUID,
      owner_id: currentUserId,
      site_id: params.site_id,
      transaction_date: params.transaction_date,
      transaction_type: params.transaction_type,
      particulars: params.particulars,
      amount: amt,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'site_cash',
      entity_id: clientUUID,
      operation_type: 'create',
      payload: { ...restParams, amount: amt, owner_id: currentUserId },
      parent_id: params.site_id,
    });

    await updateCashSiteCaches(currentUserId, params.site_id, (rows) => [
      localRecord,
      ...rows.filter((t) => t.id !== localRecord.id),
    ]);

    dataSync.notify({ entity: 'site_cash', action: 'create', payload: localRecord });
    return localRecord;
  }

  try {
    // Verify site exists and belongs to the authenticated owner
    const { data: siteRow, error: siteErr } = await supabase
      .from('sites')
      .select('id, owner_id, deleted_at')
      .eq('id', params.site_id)
      .eq('owner_id', currentUserId)
      .maybeSingle();

    if (siteErr) {
      throw new Error(formatDatabaseError(siteErr, 'Failed to verify site ownership.'));
    }
    if (!siteRow || siteRow.deleted_at) {
      throw new Error('Selected site was not found or does not belong to your account.');
    }

    const insertPayload: CashTransactionInsert = {
      id: clientUUID,
      owner_id: currentUserId,
      ...restParams,
    };

    let { data, error } = await supabase
      .from('site_cash_transactions')
      .insert(insertPayload)
      .select()
      .single();

    // Idempotent duplicate handling if the same clientUUID was already inserted
    if (error?.code === '23505') {
      const { data: existing, error: fetchErr } = await supabase
        .from('site_cash_transactions')
        .select('*')
        .eq('id', clientUUID)
        .eq('owner_id', currentUserId)
        .maybeSingle();

      if (fetchErr || !existing) {
        throw new Error(formatDatabaseError(error, 'Failed to verify existing cash transaction.'));
      }
      data = existing;
      error = null;
    }

    if (error || !data) {
      throw new Error(formatDatabaseError(error, 'Failed to add cash transaction.'));
    }

    bumpMutationEpoch(currentUserId, 'site_cash');
    await updateCashSiteCaches(currentUserId, params.site_id, (rows) => [
      data,
      ...rows.filter((t) => t.id !== data.id),
    ]);

    dataSync.notify({ entity: 'site_cash', action: 'create', payload: data });

    createNotification({
      title: params.transaction_type === 'INWARD' ? 'Cash Inward Received' : 'Cash Outward Payment',
      message: `₹${Number(data.amount || 0).toLocaleString('en-IN')} - ${data.particulars || 'Transaction'}`,
      type: 'expense',
      site_id: data.site_id,
    }).catch(() => {});

    return data;
  } catch (err: any) {
    if (currentUserId && !networkStatus.getNetworkState().isConnected) {
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'site_cash',
        entity_id: clientUUID,
        operation_type: 'create',
        payload: { ...params, owner_id: currentUserId },
        parent_id: params.site_id,
      });
      const localRecord: CashTransactionRow = {
        id: clientUUID,
        owner_id: currentUserId,
        site_id: params.site_id,
        transaction_date: params.transaction_date,
        transaction_type: params.transaction_type,
        particulars: params.particulars,
        amount: params.amount,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      dataSync.notify({ entity: 'site_cash', action: 'create', payload: localRecord });
      return localRecord;
    }
    throw err;
  }
}

/**
 * Update an existing cash transaction.
 * owner_id cannot be changed — only date, particulars, amount, type.
 */
export async function updateCashTransaction(
  id: string,
  params: Pick<CashTransactionUpdate, 'transaction_type' | 'transaction_date' | 'particulars' | 'amount'>,
  userId?: string,
): Promise<CashTransactionRow> {
  if (params.amount !== undefined) {
    const amt = Number(params.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error('Cash transaction amount must be a valid number greater than 0.');
    }
  }
  const currentUserId = await verifyAuthenticatedUser(userId);
  const siteId = await findCashSiteIdInCache(currentUserId, id);
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (!isConnected) {
    bumpMutationEpoch(currentUserId, 'site_cash');
    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'site_cash',
      entity_id: id,
      operation_type: 'update',
      payload: params,
      parent_id: siteId,
    });
    if (siteId) {
      await updateCashSiteCaches(currentUserId, siteId, (rows) =>
        rows.map((t) => (t.id === id ? { ...t, ...params, updated_at: new Date().toISOString() } : t)),
      );
    }
    dataSync.notify({ entity: 'site_cash', action: 'update', payload: { id, ...params } as any });
    return { id, ...params } as any;
  }

  try {
    const { data, error } = await supabase
      .from('site_cash_transactions')
      .update({ ...params, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('owner_id', currentUserId)
      .select()
      .single();

    if (error) {
      throw new Error(formatDatabaseError(error, 'Failed to update cash transaction.'));
    }

    bumpMutationEpoch(currentUserId, 'site_cash');
    await updateCashSiteCaches(currentUserId, data.site_id, (rows) =>
      rows.map((t) => (t.id === data.id ? data : t)),
    );
    dataSync.notify({ entity: 'site_cash', action: 'update', payload: data });
    return data;
  } catch (err: any) {
    if (currentUserId && !networkStatus.getNetworkState().isConnected) {
      bumpMutationEpoch(currentUserId, 'site_cash');
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'site_cash',
        entity_id: id,
        operation_type: 'update',
        payload: params,
        parent_id: siteId,
      });
      if (siteId) {
        await updateCashSiteCaches(currentUserId, siteId, (rows) =>
          rows.map((t) => (t.id === id ? { ...t, ...params, updated_at: new Date().toISOString() } : t)),
        );
      }
      dataSync.notify({ entity: 'site_cash', action: 'update', payload: { id, ...params } as any });
      return { id, ...params } as any;
    }
    throw err;
  }
}

/**
 * Delete a cash transaction (hard delete — cash ledger should be accurate).
 * Balance recalculates automatically on next query.
 */
export async function deleteCashTransaction(id: string, userId?: string): Promise<void> {
  const currentUserId = await verifyAuthenticatedUser(userId);
  const siteId = await findCashSiteIdInCache(currentUserId, id);
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (!isConnected) {
    bumpMutationEpoch(currentUserId, 'site_cash');
    const cancelledLocal = await offlineQueue.cancelUnsyncedEntity(currentUserId, 'site_cash', id);
    if (!cancelledLocal) {
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'site_cash',
        entity_id: id,
        operation_type: 'delete',
        payload: {},
        parent_id: siteId,
      });
    }
    if (siteId) {
      await updateCashSiteCaches(currentUserId, siteId, (rows) => rows.filter((t) => t.id !== id));
    }
    dataSync.notify({ entity: 'site_cash', action: 'delete', payload: { id } });
    return;
  }

  const { error } = await supabase
    .from('site_cash_transactions')
    .delete()
    .eq('id', id)
    .eq('owner_id', currentUserId);

  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to delete cash transaction.'));
  }

  bumpMutationEpoch(currentUserId, 'site_cash');
  if (siteId) {
    await updateCashSiteCaches(currentUserId, siteId, (rows) => rows.filter((t) => t.id !== id));
  }

  dataSync.notify({ entity: 'site_cash', action: 'delete', payload: { id } });
}

/**
 * Compute running balance array for a list of transactions ordered oldest→newest.
 * Returns transactions annotated with their running balance at each point.
 */
export function computeRunningBalance(
  transactions: CashTransactionRow[],
  openingBalance: number = 0,
): (CashTransactionRow & { runningBalance: number })[] {
  // Sort oldest first for running balance computation
  const sorted = [...transactions].sort((a, b) => {
    const dateDiff = a.transaction_date.localeCompare(b.transaction_date);
    if (dateDiff !== 0) return dateDiff;
    return a.created_at.localeCompare(b.created_at);
  });

  let balancePaise = toPaise(openingBalance);
  const result = sorted.map((t) => {
    if (t.transaction_type === 'INWARD') {
      balancePaise += toPaise(t.amount);
    } else {
      balancePaise -= toPaise(t.amount);
    }
    return { ...t, runningBalance: fromPaise(balancePaise) };
  });

  // Return in display order: newest first
  return result.reverse();
}
