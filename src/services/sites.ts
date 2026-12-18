import { formatDatabaseError } from '@/lib/errorHandler';
import { supabase } from '@/lib/supabase';
import { SiteRow } from '@/types/database';
import { SiteStatus } from '@/types/dashboard';
import { normalizeSiteStatus } from '@/lib/siteStatus';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, invalidateRequestCache } from '@/lib/requestCache';
import { offlineStorage } from './offlineStorage';
import { resolveUserId as resolveCurrentUserId } from '@/lib/supabaseHelpers';
import { generateUUID } from '@/lib/uuid';
import { offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';
import {
  formatSiteBudget,
  parseBudgetInput,
  parseDateInput,
  transformSiteRow,
  SITE_COLUMNS,
  type CreateSiteParams,
  type SiteInsert,
  type SiteUpdate,
  type SitesFetchResult,
  type SitesPageResult,
  type SiteStatusFilter,
} from './siteTransformers';
import { getSitesPage, getSitesWithCache, getSiteById } from './siteQueries';

export {
  formatSiteBudget,
  parseBudgetInput,
  parseDateInput,
  transformSiteRow,
  formatDatabaseError,
  SITE_COLUMNS,
  getSitesPage,
  getSitesWithCache,
  getSiteById,
};
export type {
  CreateSiteParams,
  SiteInsert,
  SiteUpdate,
  SitesFetchResult,
  SitesPageResult,
  SiteStatusFilter,
};

function isNetworkError(err: any): boolean {
  return Boolean(
    err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout'),
  );
}

/**
 * Insert a new site into the database or durable offline queue
 */
export async function createSite(params: CreateSiteParams, userId?: string): Promise<SiteRow> {
  const parsedStartDate =
    params.startDate && params.startDate.trim() ? parseDateInput(params.startDate) : null;
  if (params.startDate && params.startDate.trim() && !parsedStartDate) {
    throw new Error('Invalid start date. Please enter a valid calendar date.');
  }
  const parsedExpectedCompletion =
    params.expectedCompletion && params.expectedCompletion.trim()
      ? parseDateInput(params.expectedCompletion)
      : null;
  if (params.expectedCompletion && params.expectedCompletion.trim() && !parsedExpectedCompletion) {
    throw new Error('Invalid expected completion date. Please enter a valid calendar date.');
  }
  const parsedBudget =
    params.budget && params.budget.trim() ? parseBudgetInput(params.budget) : null;
  if (params.budget && params.budget.trim() && parsedBudget === null) {
    throw new Error('Invalid budget amount. Budget must be a valid non-negative number.');
  }

  const currentUserId = await resolveCurrentUserId(userId);
  const siteId = params.id?.trim() || generateUUID();

  const insertPayload: SiteInsert = {
    id: siteId,
    name: params.name.trim(),
    location: params.location.trim(),
    type: params.type,
    progress: 0,
    status: normalizeSiteStatus(params.status),
    start_date: parsedStartDate,
    expected_completion: parsedExpectedCompletion,
    budget: parsedBudget,
  };

  const isConnected = networkStatus.getNetworkState().isConnected;

  if (!isConnected) {
    if (currentUserId) bumpMutationEpoch(currentUserId, 'sites');
    const optimisticRow: SiteRow = {
      ...(insertPayload as any),
      id: siteId,
      owner_id: currentUserId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      deleted_at: null,
    };

    if (currentUserId) {
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'sites',
        entity_id: siteId,
        operation_type: 'create',
        payload: insertPayload,
      });

      const cached = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
      const currentList = cached?.data || [];
      await offlineStorage.set(currentUserId, 'sites_list', [optimisticRow, ...currentList]);
      await offlineStorage.set(currentUserId, `site_${siteId}`, optimisticRow);
    }

    dataSync.notify({ entity: 'sites', action: 'create', payload: optimisticRow });
    return optimisticRow;
  }

  try {
    const { data, error } = await supabase
      .from('sites')
      .upsert(insertPayload, { onConflict: 'id' })
      .select()
      .single();

    if (error) throw error;

    if (currentUserId) {
      bumpMutationEpoch(currentUserId, 'sites');
      invalidateRequestCache('sites_', currentUserId);
      invalidateRequestCache(`site_${data.id}`, currentUserId);
      const cached = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
      const currentList = cached?.data || [];
      const updatedList = [data, ...currentList.filter((s) => s.id !== data.id)];
      await offlineStorage.set(currentUserId, 'sites_list', updatedList);
      await offlineStorage.set(currentUserId, `site_${data.id}`, data);
    }

    dataSync.notify({ entity: 'sites', action: 'create', payload: data });
    return data;
  } catch (err: any) {
    if (isNetworkError(err) && currentUserId) {
      const optimisticRow: SiteRow = {
        ...(insertPayload as any),
        id: siteId,
        owner_id: currentUserId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        deleted_at: null,
      };

      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'sites',
        entity_id: siteId,
        operation_type: 'create',
        payload: insertPayload,
      });

      const cached = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
      const currentList = cached?.data || [];
      await offlineStorage.set(currentUserId, 'sites_list', [optimisticRow, ...currentList]);

      dataSync.notify({ entity: 'sites', action: 'create', payload: optimisticRow });
      return optimisticRow;
    }

    throw new Error(formatDatabaseError(err, 'Failed to create new site.'));
  }
}

/**
 * Update an existing site
 */
export async function updateSite(
  id: string,
  params: Partial<CreateSiteParams> & { progress?: number; status?: SiteStatus },
  userId?: string,
): Promise<SiteRow> {
  let parsedStartDate: string | null | undefined;
  if (params.startDate !== undefined) {
    parsedStartDate =
      params.startDate && params.startDate.trim() ? parseDateInput(params.startDate) : null;
    if (params.startDate && params.startDate.trim() && !parsedStartDate) {
      throw new Error('Invalid start date. Please enter a valid calendar date.');
    }
  }
  let parsedExpectedCompletion: string | null | undefined;
  if (params.expectedCompletion !== undefined) {
    parsedExpectedCompletion =
      params.expectedCompletion && params.expectedCompletion.trim()
        ? parseDateInput(params.expectedCompletion)
        : null;
    if (params.expectedCompletion && params.expectedCompletion.trim() && !parsedExpectedCompletion) {
      throw new Error('Invalid expected completion date. Please enter a valid calendar date.');
    }
  }
  let parsedBudget: number | null | undefined;
  if (params.budget !== undefined) {
    parsedBudget = params.budget && params.budget.trim() ? parseBudgetInput(params.budget) : null;
    if (params.budget && params.budget.trim() && parsedBudget === null) {
      throw new Error('Invalid budget amount. Budget must be a valid non-negative number.');
    }
  }

  const currentUserId = await resolveCurrentUserId(userId);
  const updatePayload: SiteUpdate = {
    ...(params.name ? { name: params.name.trim() } : {}),
    ...(params.location ? { location: params.location.trim() } : {}),
    ...(params.type ? { type: params.type } : {}),
    ...(params.progress !== undefined ? { progress: params.progress } : {}),
    ...(params.status ? { status: normalizeSiteStatus(params.status) } : {}),
    ...(params.startDate !== undefined ? { start_date: parsedStartDate } : {}),
    ...(params.expectedCompletion !== undefined
      ? { expected_completion: parsedExpectedCompletion }
      : {}),
    ...(params.budget !== undefined ? { budget: parsedBudget } : {}),
    updated_at: new Date().toISOString(),
  };

  const isConnected = networkStatus.getNetworkState().isConnected;

  if (!isConnected && currentUserId) {
    bumpMutationEpoch(currentUserId, 'sites');
    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'sites',
      entity_id: id,
      operation_type: 'update',
      payload: updatePayload,
    });

    const cached = await offlineStorage.get<SiteRow>(currentUserId, `site_${id}`);
    const updatedRow = { ...(cached?.data || {}), ...updatePayload, id } as SiteRow;
    await offlineStorage.set(currentUserId, `site_${id}`, updatedRow);

    const listCached = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
    if (listCached) {
      const updatedList = listCached.data.map((s) => (s.id === id ? updatedRow : s));
      await offlineStorage.set(currentUserId, 'sites_list', updatedList);
    }

    dataSync.notify({ entity: 'sites', action: 'update', payload: updatedRow });
    return updatedRow;
  }

  const { data, error } = await supabase
    .from('sites')
    .update(updatePayload)
    .eq('id', id)
    .select()
    .single();

  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to update site.'));
  }

  if (currentUserId) {
    bumpMutationEpoch(currentUserId, 'sites');
    invalidateRequestCache('sites_', currentUserId);
    invalidateRequestCache(`site_${id}`, currentUserId);
    await offlineStorage.set(currentUserId, `site_${id}`, data);
    const listCached = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
    if (listCached) {
      const updatedList = listCached.data.map((s) => (s.id === id ? data : s));
      await offlineStorage.set(currentUserId, 'sites_list', updatedList);
    }
  }

  dataSync.notify({ entity: 'sites', action: 'update', payload: data });
  return data;
}

async function cleanupDeletedSiteCaches(currentUserId: string, id: string): Promise<void> {
  if (!currentUserId) return;
  bumpMutationEpoch(currentUserId, 'sites');
  await offlineStorage.remove(currentUserId, `site_${id}`);
  const listCached = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
  if (listCached) {
    const updatedList = listCached.data.filter((s) => s.id !== id);
    await offlineStorage.set(currentUserId, 'sites_list', updatedList);
  }

  await offlineStorage.remove(currentUserId, `expenses_${id}`);
  const expensesAllCached = await offlineStorage.get<{ site_id: string }[]>(
    currentUserId,
    'expenses_all',
  );
  if (expensesAllCached && Array.isArray(expensesAllCached.data)) {
    const updatedExpenses = expensesAllCached.data.filter((e) => e.site_id !== id);
    await offlineStorage.set(currentUserId, 'expenses_all', updatedExpenses);
  }

  await offlineStorage.remove(currentUserId, `materials_${id}`);
  const materialsAllCached = await offlineStorage.get<{ site_id: string }[]>(
    currentUserId,
    'materials_all',
  );
  if (materialsAllCached && Array.isArray(materialsAllCached.data)) {
    const updatedMaterials = materialsAllCached.data.filter((m) => m.site_id !== id);
    await offlineStorage.set(currentUserId, 'materials_all', updatedMaterials);
  }

  await offlineStorage.remove(currentUserId, `cash_summary_${id}`);
  await offlineStorage.removeByPrefix(currentUserId, `cash_tx_${id}_`);

  invalidateRequestCache('sites_', currentUserId);
  invalidateRequestCache(`site_${id}`, currentUserId);
  invalidateRequestCache('expenses_', currentUserId);
  invalidateRequestCache('materials_', currentUserId);
  invalidateRequestCache('dashboard_', currentUserId);
  invalidateRequestCache(`cash_tx_${id}`, currentUserId);
  invalidateRequestCache(`cash_summary_${id}`, currentUserId);
}

/**
 * Soft delete an existing site with offline queue support
 */
export async function softDeleteSite(id: string, userId?: string): Promise<void> {
  const currentUserId = await resolveCurrentUserId(userId);
  const isConnected = networkStatus.getNetworkState().isConnected;

  const enqueueAndCleanupOfflineDelete = async () => {
    const cancelledLocal = await offlineQueue.cancelUnsyncedEntity(currentUserId, 'sites', id);
    if (!cancelledLocal) {
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'sites',
        entity_id: id,
        operation_type: 'delete',
        payload: {},
      });
    }
    await cleanupDeletedSiteCaches(currentUserId, id);
    dataSync.notify({ entity: 'sites', action: 'delete', payload: { id } });
  };

  if (!isConnected && currentUserId) {
    await enqueueAndCleanupOfflineDelete();
    return;
  }

  const rpcClient = supabase as unknown as {
    rpc?: (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ error: { code?: string; message?: string } | null }>;
  };

  try {
    let usedRpc = false;
    if (typeof rpcClient.rpc === 'function') {
      const { error: rpcError } = await rpcClient.rpc('soft_delete_site_atomic', {
        p_site_id: id,
      });
      if (!rpcError) {
        usedRpc = true;
      } else {
        const errCode = String(rpcError.code || '');
        const errMsg = String(rpcError.message || '');
        const isMissingRpc =
          errCode === '42883' ||
          errCode === 'PGRST202' ||
          (errMsg.includes('Could not find the function') &&
            errMsg.includes('soft_delete_site_atomic')) ||
          (errMsg.includes('does not exist') && errMsg.includes('soft_delete_site_atomic'));
        if (!isMissingRpc) {
          throw rpcError;
        }
      }
    }

    if (!usedRpc) {
      let query = supabase
        .from('sites')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', id);
      if (currentUserId) {
        query = query.eq('owner_id', currentUserId);
      }
      const { error } = await query;

      if (error) {
        throw error;
      }
    }
    await cleanupDeletedSiteCaches(currentUserId, id);
    dataSync.notify({ entity: 'sites', action: 'delete', payload: { id } });
  } catch (err: any) {
    if (isNetworkError(err) && currentUserId) {
      await enqueueAndCleanupOfflineDelete();
      return;
    }

    throw new Error(formatDatabaseError(err, 'Failed to delete site.'));
  }
}
