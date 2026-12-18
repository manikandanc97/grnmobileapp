import { supabase } from '@/lib/supabase';
import { Database, SiteRow } from '@/types/database';
import { formatDatabaseError } from '@/lib/errorHandler';
import type { ExpenseWithSite } from '@/types/dashboard';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, fetchAllSupabasePages, getMutationEpoch, getWithShortTtl, invalidateRequestCache } from '@/lib/requestCache';

import { createNotification } from './notifications';
import { offlineStorage } from './offlineStorage';
import { offlineQueue, generateUUID } from './offlineQueue';
import { networkStatus } from './networkStatus';
import { normalizeExpenseCategory, toLegacyExpenseCategory } from '@/lib/constants/expenses';
import { formatCurrency } from '@/lib/finance';

function buildIlikeOr(columns: string[], rawQuery: string): string | null {
  const safe = rawQuery.trim().replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!safe) return null;
  return columns.map((col) => `${col}.ilike.%${safe}%`).join(',');
}

export type { ExpenseRow, ExpenseWithSite } from '@/types/dashboard';
export type ExpenseInsert = Database['public']['Tables']['expenses']['Insert'];
export type ExpenseUpdate = Database['public']['Tables']['expenses']['Update'];

/**
 * Returns the site name from a joined expense row, handling PostgREST array/object quirks.
 */
export function getExpenseSiteName(expense: ExpenseWithSite): string {
  if (!expense.sites) return 'Unknown Site';
  // Sometimes PostgREST returns an array for joins, sometimes a single object
  const sitesObj = expense.sites as any;
  if (Array.isArray(sitesObj)) {
    return sitesObj[0]?.name ?? 'Unknown Site';
  }
  return expense.sites.name ?? 'Unknown Site';
}

/**
 * Fetch all expenses (not soft-deleted), joined with site name.
 * Optionally filter by site_id.
 * Results are sorted newest-date first.
 */

async function resolveUserId(userId?: string): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession();
    const sessionUserId = data.session?.user?.id || '';
    if (userId && sessionUserId && userId !== sessionUserId) {
      return '';
    }
    return sessionUserId || userId || '';
  } catch {
    return '';
  }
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
      offlineQueue.getPendingDeleteIds ? offlineQueue.getPendingDeleteIds(userId, 'expenses') : Promise.resolve(new Set<string>()),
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

export async function upsertExpenseInOfflineCaches(userId: string, row: ExpenseWithSite): Promise<void> {
  if (!userId || !row?.id) return;
  try {
    await offlineStorage.set(userId, `expense_${row.id}`, row);
    const listKeys = ['expenses_all', ...(row.site_id ? [`expenses_${row.site_id}`] : [])];
    await Promise.all(
      listKeys.map(async (key) => {
        const cached = await offlineStorage.get<ExpenseWithSite[]>(userId, key);
        const list = Array.isArray(cached?.data) ? cached.data : [];
        const exists = list.some((e) => e.id === row.id);
        const nextList = exists
          ? list.map((e) => (e.id === row.id ? { ...e, ...row } : e))
          : [row, ...list];
        await offlineStorage.set(userId, key, nextList);
      }),
    );
  } catch {
    // Non-fatal cache sync error
  }
}

async function removeExpenseFromOfflineCaches(userId: string, id: string, siteId?: string): Promise<void> {
  if (!userId || !id) return;
  try {
    await offlineStorage.remove(userId, `expense_${id}`);
    const listKeys = ['expenses_all', ...(siteId ? [`expenses_${siteId}`] : [])];
    await Promise.all(
      listKeys.map(async (key) => {
        const cached = await offlineStorage.get<ExpenseWithSite[]>(userId, key);
        if (!cached?.data || !Array.isArray(cached.data)) return;
        await offlineStorage.set(
          userId,
          key,
          cached.data.filter((e) => e.id !== id),
        );
      }),
    );
  } catch {
    // Non-fatal cache cleanup error
  }
}

/**
 * Fetch all expenses with offline cache fallback, scoped to non-deleted sites.
 */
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
  const orSearch = buildIlikeOr(['title', 'category', 'vendor', 'notes', 'reference'], params?.searchQuery ?? '');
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

  let items = ((data ?? []) as any[]) as ExpenseWithSite[];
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
              const newerCached = await offlineStorage.get<ExpenseWithSite[]>(currentUserId, cacheKey);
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
export async function getExpenseById(id: string, userId?: string): Promise<ExpenseWithSite | null> {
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

/**
 * Create a new expense with offline queue support
 */
export async function createExpense(expense: ExpenseInsert, userId?: string): Promise<ExpenseWithSite> {
  const amt = Number(expense.amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    throw new Error('Expense amount must be a valid number greater than 0.');
  }
  const currentUserId = await resolveUserId(userId || expense.owner_id);
  const expenseId = typeof expense.id === 'string' && expense.id.trim() ? expense.id.trim() : generateUUID();

  const insertPayload: ExpenseInsert = {
    ...expense,
    amount: amt,
    id: expenseId,
    owner_id: currentUserId,
    category: expense.category === null ? null : normalizeExpenseCategory(expense.category),
  };

  const isConnected = networkStatus.getNetworkState().isConnected;

  if (!isConnected && currentUserId) {
    bumpMutationEpoch(currentUserId, 'expenses');
    const optimisticRow: ExpenseWithSite = {
      ...(insertPayload as any),
      id: expenseId,
      owner_id: currentUserId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      deleted_at: null,
      sites: { name: 'Site' },
    };

    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'expenses',
      entity_id: expenseId,
      operation_type: 'create',
      payload: insertPayload,
      parent_id: expense.site_id,
    });

    await upsertExpenseInOfflineCaches(currentUserId, optimisticRow);
    invalidateRequestCache('expenses_', currentUserId);
    invalidateRequestCache('dashboard_', currentUserId);

    dataSync.notify({ entity: 'expenses', action: 'create', payload: optimisticRow });
    return optimisticRow;
  }

  try {
    let finalPayload: ExpenseInsert = insertPayload;
    let { data, error } = await supabase
      .from('expenses')
      .upsert(finalPayload, { onConflict: 'id' })
      .select(`
        *,
        sites (
          name
        )
      `)
      .single();

    // Fallback: If remote DB only allows Migration 001 categories ('Materials', 'Labor', 'Transport', 'Equipment', 'Other')
    if (error && (error.code === '23514' || error.message?.includes('expenses_category_check'))) {
      const legacyCategory = toLegacyExpenseCategory(finalPayload.category);
      finalPayload = { ...finalPayload, category: legacyCategory };
      const retryRes = await supabase
        .from('expenses')
        .upsert(finalPayload, { onConflict: 'id' })
        .select(`
          *,
          sites (
            name
          )
        `)
        .single();
      data = retryRes.data;
      error = retryRes.error;
    }

    if (error) throw error;

    const created = data as ExpenseWithSite;
    if (currentUserId) {
      bumpMutationEpoch(currentUserId, 'expenses');
      await upsertExpenseInOfflineCaches(currentUserId, created);
      invalidateRequestCache('expenses_', currentUserId);
      invalidateRequestCache('dashboard_', currentUserId);
    }

    dataSync.notify({ entity: 'expenses', action: 'create', payload: created });

    const siteName = getExpenseSiteName(created);
    createNotification({
      title: 'New Expense Added',
      message: `${formatCurrency(Number(created.amount || 0))} added for ${created.category || 'project'} (${siteName})`,
      type: 'expense',
      site_id: created.site_id,
    }).catch(() => {});

    return created;
  } catch (err: any) {
    const isNetwork =
      err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout');

    if (isNetwork && currentUserId) {
      bumpMutationEpoch(currentUserId, 'expenses');
      const optimisticRow: ExpenseWithSite = {
        ...(insertPayload as any),
        id: expenseId,
        owner_id: currentUserId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        deleted_at: null,
        sites: { name: 'Site' },
      };

      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'expenses',
        entity_id: expenseId,
        operation_type: 'create',
        payload: insertPayload,
        parent_id: expense.site_id,
      });

      await upsertExpenseInOfflineCaches(currentUserId, optimisticRow);
      invalidateRequestCache('expenses_', currentUserId);
      invalidateRequestCache('dashboard_', currentUserId);

      dataSync.notify({ entity: 'expenses', action: 'create', payload: optimisticRow });
      return optimisticRow;
    }

    throw new Error(formatDatabaseError(err, 'Failed to add expense.'));
  }
}

/**
 * Update an existing expense
 */
export async function updateExpense(
  id: string,
  params: Partial<ExpenseUpdate>,
  userId?: string,
): Promise<ExpenseWithSite> {
  if (params.amount !== undefined) {
    const amt = Number(params.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error('Expense amount must be a valid number greater than 0.');
    }
  }
  const currentUserId = await resolveUserId(userId);
  const updatePayload: ExpenseUpdate = {
    ...params,
    ...(params.category === null
      ? { category: null }
      : params.category !== undefined
        ? { category: normalizeExpenseCategory(params.category) }
        : {}),
    updated_at: new Date().toISOString(),
  };

  const isConnected = networkStatus.getNetworkState().isConnected;

  if (!isConnected && currentUserId) {
    bumpMutationEpoch(currentUserId, 'expenses');
    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'expenses',
      entity_id: id,
      operation_type: 'update',
      payload: updatePayload,
      parent_id: params.site_id,
    });

    const cached = await offlineStorage.get<ExpenseWithSite>(currentUserId, `expense_${id}`);
    const updatedRow = { ...(cached?.data || {}), ...updatePayload, id } as ExpenseWithSite;
    await upsertExpenseInOfflineCaches(currentUserId, updatedRow);
    invalidateRequestCache('expenses_', currentUserId);
    invalidateRequestCache('dashboard_', currentUserId);

    dataSync.notify({ entity: 'expenses', action: 'update', payload: updatedRow });
    return updatedRow;
  }

  let updateQuery = supabase
    .from('expenses')
    .update(updatePayload)
    .eq('id', id);
  if (currentUserId) {
    updateQuery = updateQuery.eq('owner_id', currentUserId);
  }
  let { data, error } = await updateQuery
    .select(`
      *,
      sites (
        name
      )
    `)
    .single();

  if (error && (error.code === '23514' || error.message?.includes('expenses_category_check')) && updatePayload.category) {
    const legacyCategory = toLegacyExpenseCategory(updatePayload.category);
    const retryRes = await supabase
      .from('expenses')
      .update({ ...updatePayload, category: legacyCategory })
      .eq('id', id)
      .select(`
        *,
        sites (
          name
        )
      `)
      .single();
    data = retryRes.data;
    error = retryRes.error;
  }

  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to update expense.'));
  }

  const updated = data as ExpenseWithSite;
  if (currentUserId) {
    bumpMutationEpoch(currentUserId, 'expenses');
    await upsertExpenseInOfflineCaches(currentUserId, updated);
    invalidateRequestCache('expenses_', currentUserId);
    invalidateRequestCache('dashboard_', currentUserId);
  }

  dataSync.notify({ entity: 'expenses', action: 'update', payload: updated });
  return updated;
}

/**
 * Soft delete an expense by setting deleted_at to current timestamp, with offline queue support.
 */
export async function softDeleteExpense(id: string, userId?: string): Promise<void> {
  const currentUserId = await resolveUserId(userId);
  const existingCached = currentUserId
    ? await offlineStorage.get<ExpenseWithSite>(currentUserId, `expense_${id}`)
    : null;
  const siteId = existingCached?.data?.site_id;
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (!isConnected && currentUserId) {
    bumpMutationEpoch(currentUserId, 'expenses');
    const cancelledLocal = await offlineQueue.cancelUnsyncedEntity(currentUserId, 'expenses', id);
    if (!cancelledLocal) {
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'expenses',
        entity_id: id,
        operation_type: 'delete',
        payload: {},
        parent_id: siteId,
      });
    }
    await removeExpenseFromOfflineCaches(currentUserId, id, siteId);
    invalidateRequestCache('expenses_', currentUserId);
    invalidateRequestCache('dashboard_', currentUserId);
    dataSync.notify({ entity: 'expenses', action: 'delete', payload: { id } });
    return;
  }

  try {
    let query = supabase
      .from('expenses')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id);
    if (currentUserId) {
      query = query.eq('owner_id', currentUserId);
    }
    const { error } = await query;

    if (error) {
      throw error;
    }

    if (currentUserId) {
      bumpMutationEpoch(currentUserId, 'expenses');
      await removeExpenseFromOfflineCaches(currentUserId, id, siteId);
      invalidateRequestCache('expenses_', currentUserId);
      invalidateRequestCache('dashboard_', currentUserId);
    }

    dataSync.notify({ entity: 'expenses', action: 'delete', payload: { id } });
  } catch (err: any) {
    const isNetwork =
      err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout');

    if (isNetwork && currentUserId) {
      bumpMutationEpoch(currentUserId, 'expenses');
      const cancelledLocal = await offlineQueue.cancelUnsyncedEntity(currentUserId, 'expenses', id);
      if (!cancelledLocal) {
        await offlineQueue.enqueue({
          owner_id: currentUserId,
          entity_type: 'expenses',
          entity_id: id,
          operation_type: 'delete',
          payload: {},
          parent_id: siteId,
        });
      }
      await removeExpenseFromOfflineCaches(currentUserId, id, siteId);
      invalidateRequestCache('expenses_', currentUserId);
      invalidateRequestCache('dashboard_', currentUserId);
      dataSync.notify({ entity: 'expenses', action: 'delete', payload: { id } });
      return;
    }
    throw new Error(formatDatabaseError(err, 'Failed to delete expense.'));
  }
}

