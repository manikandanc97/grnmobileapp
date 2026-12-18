import { supabase } from '@/lib/supabase';
import { SiteRow } from '@/types/database';
import { formatDatabaseError } from '@/lib/errorHandler';
import type { ExpenseWithSite } from '@/types/dashboard';
import { dataSync } from '@/lib/dataSync';
import {
  fetchAllSupabasePages,
  getMutationEpoch,
  getWithShortTtl,
} from '@/lib/requestCache';
import { offlineStorage } from './offlineStorage';
import { resolveUserId } from '@/lib/supabaseHelpers';
import { offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';

function buildIlikeOr(columns: string[], rawQuery: string): string | null {
  const safe = rawQuery.trim().replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!safe) return null;
  return columns.map((col) => `${col}.ilike.%${safe}%`).join(',');
}

/**
 * Returns the site name from a joined expense row, handling PostgREST array/object quirks.
 */
export function getExpenseSiteName(expense: ExpenseWithSite): string {
  if (!expense.sites) return 'Unknown Site';
  const sitesObj = expense.sites as any;
  if (Array.isArray(sitesObj)) {
    return sitesObj[0]?.name ?? 'Unknown Site';
  }
  return expense.sites.name ?? 'Unknown Site';
}

export interface ExpensesFetchResult {
  data: ExpenseWithSite[];
  isCached: boolean;
  cachedAt: string | null;
  isPartialCache?: boolean;
  totalCount?: number;
}

async function filterCachedExpensesByActiveSites(
  userId: string,
  items: ExpenseWithSite[],
): Promise<ExpenseWithSite[]> {
  try {
    const [sitesCached, pendingDeletes] = await Promise.all([
      offlineStorage.get<SiteRow[]>(userId, 'sites_list'),
      offlineQueue.getPendingDeleteIds
        ? offlineQueue.getPendingDeleteIds(userId, 'expenses')
        : Promise.resolve(new Set<string>()),
    ]);
    let filtered = items;
    if (pendingDeletes.size > 0) {
      filtered = filtered.filter((e) => !pendingDeletes.has(e.id));
    }
    if (!sitesCached || !Array.isArray(sitesCached.data)) {
      return filtered;
    }
    const activeSiteIds = new Set(
      sitesCached.data.filter((s) => !s.deleted_at).map((s) => s.id),
    );
    return filtered.filter((e) => activeSiteIds.has(e.site_id));
  } catch {
    return items;
  }
}

export const EXPENSE_COLUMNS =
  'id, owner_id, site_id, title, amount, category, vendor, payment_method, payment_status, reference, notes, expense_date, entry_kind, entry_mode, quantity, unit, rate, linked_material_id, linked_expense_id, linked_cash_transaction_id, created_at, updated_at, deleted_at';

export interface ExpensesPageResult {
  items: ExpenseWithSite[];
  nextCursor: { expenseDate: string; id: string } | null;
  hasMore: boolean;
}

/**
 * Fetch a deterministic cursor-paginated page of active expenses, reconciled with pending offline operations.
 */
export async function getExpensesPage(params?: {
  siteId?: string;
  userId?: string;
  category?: string;
  paymentStatus?: string;
  fromDate?: string;
  toDate?: string;
  searchQuery?: string;
  cursorDate?: string;
  cursorId?: string;
  limit?: number;
}): Promise<ExpensesPageResult> {
  const currentUserId = await resolveUserId(params?.userId);
  const pageSize = Math.max(1, Math.min(params?.limit ?? 20, 100));
  let query = supabase
    .from('expenses')
    .select(`${EXPENSE_COLUMNS}, sites!inner(name, deleted_at)`)
    .is('deleted_at', null)
    .is('sites.deleted_at', null)
    .order('expense_date', { ascending: false })
    .order('id', { ascending: false })
    .limit(pageSize + 1);

  if (params?.siteId) {
    query = query.eq('site_id', params.siteId);
  }
  if (params?.category && params.category !== 'All') {
    query = query.eq('category', params.category);
  }
  if (params?.paymentStatus && params.paymentStatus !== 'All') {
    query = query.eq('payment_status', params.paymentStatus);
  }
  if (params?.fromDate) {
    query = query.gte('expense_date', params.fromDate);
  }
  if (params?.toDate) {
    query = query.lte('expense_date', params.toDate);
  }
  const orSearch = buildIlikeOr(
    ['title', 'category', 'vendor', 'notes', 'reference'],
    params?.searchQuery ?? '',
  );
  if (orSearch) {
    query = query.or(orSearch);
  }
  if (params?.cursorDate && params?.cursorId) {
    query = query.or(
      `expense_date.lt.${params.cursorDate},and(expense_date.eq.${params.cursorDate},id.lt.${params.cursorId})`,
    );
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to fetch expenses page.'));
  }

  let items = (data ?? []) as any[] as ExpenseWithSite[];
  const hasMore = items.length > pageSize;
  items = hasMore ? items.slice(0, pageSize) : items;

  if (currentUserId) {
    const pendingDeletes = offlineQueue.getPendingDeleteIds
      ? await offlineQueue.getPendingDeleteIds(currentUserId, 'expenses')
      : new Set<string>();
    if (pendingDeletes.size > 0) {
      items = items.filter((e) => !pendingDeletes.has(e.id));
    }
    if (!params?.cursorDate && typeof offlineQueue.getQueue === 'function') {
      const queue = await offlineQueue.getQueue(currentUserId);
      const pendingCreates = queue
        .filter(
          (op) =>
            op.entity_type === 'expenses' &&
            op.operation_type === 'create' &&
            (!params?.siteId || op.parent_id === params.siteId),
        )
        .map((op) => ({
          ...op.payload,
          id: op.entity_id,
          owner_id: op.owner_id,
          created_at: op.created_at,
          updated_at: op.created_at,
          deleted_at: null,
          sites: { name: 'Site' },
        })) as ExpenseWithSite[];
      const seenIds = new Set(items.map((e) => e.id));
      items = [...pendingCreates.filter((c) => !seenIds.has(c.id)), ...items];
    }
  }

  const last = items[items.length - 1];
  return {
    items,
    hasMore,
    nextCursor: hasMore && last ? { expenseDate: last.expense_date, id: last.id } : null,
  };
}

/**
 * Fetch all expenses with offline cache fallback, scoped to non-deleted sites.
 */
export async function getExpensesWithCache(
  siteId?: string,
  userId?: string,
  forceRefresh = false,
): Promise<ExpensesFetchResult> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `expenses_${siteId || 'all'}`;
  if (forceRefresh) {
    await networkStatus.refresh();
  }
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    return getWithShortTtl(
      currentUserId,
      cacheKey,
      10_000,
      async () => {
        try {
          const startEpoch = getMutationEpoch(currentUserId, 'expenses');
          let items = await fetchAllSupabasePages<ExpenseWithSite>(() => {
            let query = supabase
              .from('expenses')
              .select(`${EXPENSE_COLUMNS}, sites!inner(name, deleted_at)`)
              .is('deleted_at', null)
              .is('sites.deleted_at', null)
              .order('expense_date', { ascending: false })
              .order('id', { ascending: false });

            if (siteId) {
              query = query.eq('site_id', siteId);
            }
            return query;
          });

          networkStatus.confirmSupabaseReachable?.();
          if (currentUserId) {
            const pendingDeletes = offlineQueue.getPendingDeleteIds
              ? await offlineQueue.getPendingDeleteIds(currentUserId, 'expenses')
              : new Set<string>();
            if (pendingDeletes.size > 0) {
              items = items.filter((e) => !pendingDeletes.has(e.id));
            }
            if (getMutationEpoch(currentUserId, 'expenses') === startEpoch) {
              await offlineStorage.set(currentUserId, cacheKey, items);
            } else {
              const newerCached = await offlineStorage.get<ExpenseWithSite[]>(
                currentUserId,
                cacheKey,
              );
              if (newerCached?.data) {
                items = await filterCachedExpensesByActiveSites(currentUserId, newerCached.data);
              }
            }
          }
          return { data: items, isCached: false, cachedAt: null };
        } catch (err) {
          if (__DEV__) {
            console.warn('[expenses] Remote fetch failed, trying cache:', err);
          }
          if (currentUserId) {
            const cached = await offlineStorage.get<ExpenseWithSite[]>(currentUserId, cacheKey);
            if (cached && cached.data) {
              const scoped = await filterCachedExpensesByActiveSites(currentUserId, cached.data);
              return {
                data: scoped,
                isCached: true,
                cachedAt: cached.cachedAt,
                isPartialCache: Boolean(cached.isTruncated),
                totalCount: cached.totalCount,
              };
            }
          }
          throw new Error(formatDatabaseError(err, 'Failed to fetch expenses.'));
        }
      },
      forceRefresh || dataSync.isStale('expenses'),
    );
  }

  // Offline
  if (currentUserId) {
    const cached = await offlineStorage.get<ExpenseWithSite[]>(currentUserId, cacheKey);
    if (cached && cached.data) {
      const scoped = await filterCachedExpensesByActiveSites(currentUserId, cached.data);
      return { data: scoped, isCached: true, cachedAt: cached.cachedAt };
    }
  }

  throw new Error('Unable to connect. No cached expenses available.');
}

export async function getExpenses(siteId?: string, userId?: string): Promise<ExpenseWithSite[]> {
  const res = await getExpensesWithCache(siteId, userId);
  return res.data;
}

/**
 * Fetch only `labour_advance` expenses for a specific site (used by Weekly Salary).
 * Avoids loading unrelated expenses, material purchases, and payments.
 */
export async function getSiteLabourAdvanceExpenses(
  siteId: string,
  userId?: string,
  forceRefresh = false,
): Promise<ExpenseWithSite[]> {
  const normalizedSiteId = (siteId || '').trim();
  if (!normalizedSiteId) return [];

  const currentUserId = await resolveUserId(userId);
  const cacheKey = `expenses_labour_advances_${normalizedSiteId}`;
  const fullSiteCacheKey = `expenses_${normalizedSiteId}`;
  const isConnected = networkStatus.getNetworkState().isConnected;

  const readOfflineAdvances = async (): Promise<ExpenseWithSite[] | null> => {
    if (!currentUserId) return null;
    const scopedCached = await offlineStorage.get<ExpenseWithSite[]>(currentUserId, cacheKey);
    if (scopedCached?.data) {
      return scopedCached.data.filter((e) => !e.deleted_at && e.entry_kind === 'labour_advance');
    }
    const siteCached = await offlineStorage.get<ExpenseWithSite[]>(currentUserId, fullSiteCacheKey);
    if (siteCached?.data) {
      return siteCached.data.filter((e) => !e.deleted_at && e.entry_kind === 'labour_advance');
    }
    return null;
  };

  if (!isConnected) {
    return (await readOfflineAdvances()) ?? [];
  }

  return getWithShortTtl(
    currentUserId,
    cacheKey,
    10_000,
    async () => {
      try {
        let items = await fetchAllSupabasePages<ExpenseWithSite>(() => {
          let query = supabase
            .from('expenses')
            .select(`${EXPENSE_COLUMNS}, sites!inner(name, deleted_at)`)
            .eq('site_id', normalizedSiteId)
            .eq('entry_kind', 'labour_advance')
            .is('deleted_at', null)
            .is('sites.deleted_at', null)
            .order('expense_date', { ascending: false })
            .order('id', { ascending: false });
          if (currentUserId) {
            query = query.eq('owner_id', currentUserId);
          }
          return query;
        });

        if (currentUserId) {
          const pendingDeletes = offlineQueue.getPendingDeleteIds
            ? await offlineQueue.getPendingDeleteIds(currentUserId, 'expenses')
            : new Set<string>();
          if (pendingDeletes.size > 0) {
            items = items.filter((e) => !pendingDeletes.has(e.id));
          }
          await offlineStorage.set(currentUserId, cacheKey, items);
        }
        return items;
      } catch (err) {
        const fallback = await readOfflineAdvances();
        if (fallback) return fallback;
        throw new Error(formatDatabaseError(err, 'Failed to fetch labour advance expenses.'));
      }
    },
    forceRefresh || dataSync.isStale('expenses'),
  );
}

/**
 * Fetch a single expense by ID with offline cache fallback
 */
export async function getExpenseById(
  id: string,
  userId?: string,
): Promise<ExpenseWithSite | null> {
  const currentUserId = await resolveUserId(userId);
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    try {
      const { data, error } = await supabase
        .from('expenses')
        .select(`
          *,
          sites (
            name
          )
        `)
        .eq('id', id)
        .is('deleted_at', null)
        .single();

      if (error) {
        if (error.code === 'PGRST116') return null;
        throw error;
      }

      if (data && currentUserId) {
        await offlineStorage.set(currentUserId, `expense_${id}`, data);
      }
      return (data as any) ?? null;
    } catch (err) {
      if (currentUserId) {
        const cached = await offlineStorage.get<ExpenseWithSite>(currentUserId, `expense_${id}`);
        if (cached) return cached.data;
      }
      throw new Error(formatDatabaseError(err, 'Failed to fetch expense details.'));
    }
  }

  // Offline
  if (currentUserId) {
    const cached = await offlineStorage.get<ExpenseWithSite>(currentUserId, `expense_${id}`);
    if (cached) return cached.data;
  }

  throw new Error('Unable to connect to fetch expense details.');
}

export interface ExpenseSummaryStatsResult {
  totalAmount: number;
  thisMonthAmount: number;
  pendingAmount: number;
  activeSites: number;
}

export async function getExpenseSummaryStats(
  siteId?: string,
  isCurrentMonth: (dateStr: string) => boolean = () => false,
): Promise<ExpenseSummaryStatsResult> {
  const rows = await fetchAllSupabasePages<{
    amount: number;
    expense_date: string;
    payment_status: string;
    site_id: string;
  }>(() => {
    let q = supabase
      .from('expenses')
      .select('amount, expense_date, payment_status, site_id, sites!inner(deleted_at)')
      .is('deleted_at', null)
      .is('sites.deleted_at', null)
      .order('id', { ascending: true });
    if (siteId) {
      q = q.eq('site_id', siteId);
    }
    return q;
  });

  const totalAmount = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
  const thisMonthAmount = rows
    .filter((r) => isCurrentMonth(r.expense_date))
    .reduce((s, r) => s + Number(r.amount || 0), 0);
  const pendingAmount = rows
    .filter((r) => r.payment_status === 'Pending')
    .reduce((s, r) => s + Number(r.amount || 0), 0);
  const activeSites = new Set(rows.map((r) => r.site_id).filter(Boolean)).size;
  return { totalAmount, thisMonthAmount, pendingAmount, activeSites };
}
