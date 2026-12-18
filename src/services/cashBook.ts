import { supabase } from '@/lib/supabase';
import { formatDatabaseError } from '@/lib/errorHandler';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, invalidateRequestCache } from '@/lib/requestCache';
import { createNotification } from './notifications';
import { offlineStorage } from './offlineStorage';
import { generateUUID, offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';
import { formatCurrency } from '@/lib/finance';
import { verifyAuthenticatedUser as verifySupabaseAuthenticatedUser } from '@/lib/supabaseHelpers';
import {
  type CashBookSummary,
  type CashTransactionInsert,
  type CashTransactionRow,
  type CashTransactionsFetchResult,
  type CashTransactionUpdate,
  computeCashBookSummaryFromRows,
  computeRunningBalance,
  type TransactionType,
} from '@/lib/cashBookCalculations';
import {
  CASH_TX_COLUMNS,
  getCashTransactionsWithCache,
  getCashTransactionsPage,
  getCashTransactions,
  getCashBookSummary,
  type CashTransactionsPageResult,
} from './cashBookQueries';

export {
  CASH_TX_COLUMNS,
  getCashTransactionsWithCache,
  getCashTransactionsPage,
  getCashTransactions,
  getCashBookSummary,
  computeCashBookSummaryFromRows,
  computeRunningBalance,
};
export type {
  CashBookSummary,
  CashTransactionInsert,
  CashTransactionRow,
  CashTransactionsFetchResult,
  CashTransactionUpdate,
  CashTransactionsPageResult,
  TransactionType,
};

async function verifyAuthenticatedUser(userId?: string): Promise<string> {
  return verifySupabaseAuthenticatedUser(
    userId,
    'You must be signed in to manage cash transactions.',
  );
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
    const cached = await offlineStorage.get<CashTransactionRow[]>(
      userId,
      `cash_tx_${sid}_all_all_all`,
    );
    if (cached?.data?.some((t) => t.id === txId)) {
      return sid;
    }
  }
  return undefined;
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
      message: `${formatCurrency(Number(data.amount || 0))} - ${data.particulars || 'Transaction'}`,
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
  params: Pick<
    CashTransactionUpdate,
    'transaction_type' | 'transaction_date' | 'particulars' | 'amount'
  >,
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

  const enqueueOfflineUpdate = async () => {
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
        rows.map((t) =>
          t.id === id ? { ...t, ...params, updated_at: new Date().toISOString() } : t,
        ),
      );
    }
    dataSync.notify({ entity: 'site_cash', action: 'update', payload: { id, ...params } as any });
    return { id, ...params } as any;
  };

  if (!isConnected) {
    return enqueueOfflineUpdate();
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
      return enqueueOfflineUpdate();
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
