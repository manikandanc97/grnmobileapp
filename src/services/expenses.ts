import { supabase } from '@/lib/supabase';
import { Database } from '@/types/database';
import { formatDatabaseError } from '@/lib/errorHandler';
import type { ExpenseWithSite } from '@/types/dashboard';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, invalidateRequestCache } from '@/lib/requestCache';
import { createNotification } from './notifications';
import { offlineStorage } from './offlineStorage';
import { generateUUID } from '@/lib/uuid';
import { resolveUserId } from '@/lib/supabaseHelpers';
import { offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';
import { normalizeExpenseCategory, toLegacyExpenseCategory } from '@/lib/constants/expenses';
import { formatCurrency } from '@/lib/finance';
import {
  EXPENSE_COLUMNS,
  getExpenseSiteName,
  getExpensesPage,
  getExpensesWithCache,
  getExpenses,
  getSiteLabourAdvanceExpenses,
  getExpenseById,
  getExpenseSummaryStats,
  type ExpensesFetchResult,
  type ExpensesPageResult,
  type ExpenseSummaryStatsResult,
} from './expenseQueries';

export {
  EXPENSE_COLUMNS,
  getExpenseSiteName,
  getExpensesPage,
  getExpensesWithCache,
  getExpenses,
  getSiteLabourAdvanceExpenses,
  getExpenseById,
  getExpenseSummaryStats,
};
export type { ExpensesFetchResult, ExpensesPageResult, ExpenseSummaryStatsResult };
export type { ExpenseRow, ExpenseWithSite } from '@/types/dashboard';
export type ExpenseInsert = Database['public']['Tables']['expenses']['Insert'];
export type ExpenseUpdate = Database['public']['Tables']['expenses']['Update'];

function isNetworkError(err: any): boolean {
  return Boolean(
    err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout'),
  );
}

export async function upsertExpenseInOfflineCaches(
  userId: string,
  row: ExpenseWithSite,
): Promise<void> {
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
    if (row.site_id) {
      bumpMutationEpoch(userId, `weekly_salary_${row.site_id}`);
      const advKey = `expenses_labour_advances_${row.site_id}`;
      const advCached = await offlineStorage.get<ExpenseWithSite[]>(userId, advKey);
      if (Array.isArray(advCached?.data)) {
        const filtered = advCached.data.filter((e) => e.id !== row.id);
        const nextAdv =
          row.entry_kind === 'labour_advance' && !row.deleted_at ? [row, ...filtered] : filtered;
        await offlineStorage.set(userId, advKey, nextAdv);
      }
      invalidateRequestCache(`weekly_salary_view_${userId}_${row.site_id}_`, userId);
    }
  } catch {
    // Non-fatal cache sync error
  }
}

async function removeExpenseFromOfflineCaches(
  userId: string,
  id: string,
  siteId?: string,
): Promise<void> {
  if (!userId || !id) return;
  try {
    await offlineStorage.remove(userId, `expense_${id}`);
    const listKeys = [
      'expenses_all',
      ...(siteId ? [`expenses_${siteId}`, `expenses_labour_advances_${siteId}`] : []),
    ];
    if (siteId) {
      bumpMutationEpoch(userId, `weekly_salary_${siteId}`);
      invalidateRequestCache(`weekly_salary_view_${userId}_${siteId}_`, userId);
    }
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
 * Create a new expense with offline queue support
 */
export async function createExpense(
  expense: ExpenseInsert,
  userId?: string,
): Promise<ExpenseWithSite> {
  const amt = Number(expense.amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    throw new Error('Expense amount must be a valid number greater than 0.');
  }
  const currentUserId = await resolveUserId(userId || expense.owner_id);
  const expenseId =
    typeof expense.id === 'string' && expense.id.trim() ? expense.id.trim() : generateUUID();

  const insertPayload: ExpenseInsert = {
    ...expense,
    amount: amt,
    id: expenseId,
    owner_id: currentUserId,
    category: expense.category === null ? null : normalizeExpenseCategory(expense.category),
  };

  const enqueueOptimisticCreate = async (): Promise<ExpenseWithSite> => {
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
  };

  const isConnected = networkStatus.getNetworkState().isConnected;
  if (!isConnected && currentUserId) {
    return enqueueOptimisticCreate();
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
    if (isNetworkError(err) && currentUserId) {
      return enqueueOptimisticCreate();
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

  let updateQuery = supabase.from('expenses').update(updatePayload).eq('id', id);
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

  if (
    error &&
    (error.code === '23514' || error.message?.includes('expenses_category_check')) &&
    updatePayload.category
  ) {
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

  const enqueueAndCleanupOfflineDelete = async () => {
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
  };

  if (!isConnected && currentUserId) {
    await enqueueAndCleanupOfflineDelete();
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
    if (isNetworkError(err) && currentUserId) {
      await enqueueAndCleanupOfflineDelete();
      return;
    }
    throw new Error(formatDatabaseError(err, 'Failed to delete expense.'));
  }
}
