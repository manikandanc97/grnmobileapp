import { parseAppError } from '@/lib/errorHandler';
import { formatCurrency } from '@/lib/finance';
import { supabase } from '@/lib/supabase';
import { Database, SiteRow } from '@/types/database';
import { SiteItem, SiteStatus, SiteType } from '@/types/dashboard';
import { IN_PROGRESS_DB_STATUSES, normalizeSiteStatus } from '@/lib/siteStatus';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, fetchAllSupabasePages, getMutationEpoch, getWithShortTtl, invalidateRequestCache } from '@/lib/requestCache';

import { parseStrictDateInput } from '@/lib/dateUtils';
import { offlineStorage } from './offlineStorage';
import { offlineQueue, generateUUID } from './offlineQueue';
import { networkStatus } from './networkStatus';

function buildIlikeOr(columns: string[], rawQuery: string): string | null {
  const safe = rawQuery.trim().replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!safe) return null;
  return columns.map((col) => `${col}.ilike.%${safe}%`).join(',');
}

export type SiteInsert = Database['public']['Tables']['sites']['Insert'];
export type SiteUpdate = Database['public']['Tables']['sites']['Update'];

export interface CreateSiteParams {
  id?: string;
  name: string;
  location: string;
  type: SiteType;
  status?: SiteStatus;
  startDate?: string;
  expectedCompletion?: string;
  budget?: string;
}

/**
 * Format numeric budget into user-friendly currency string using centralized formatCurrency
 */
export function formatSiteBudget(budget: number | null): string | undefined {
  if (budget === null || budget === undefined) return undefined;
  return formatCurrency(budget);
}

/**
 * Parse input string into a standard non-negative finite numeric budget.
 * Returns null for empty input or invalid/negative/non-finite strings.
 */
export function parseBudgetInput(value: string): number | null {
  if (!value || !value.trim()) return null;
  const clean = value.replace(/[₹,\s]/g, '').toLowerCase();
  const match = clean.match(/^([+-]?\d+(?:\.\d+)?)(cr|lakh|l|k)?$/);
  if (!match) return null;
  const base = Number(match[1]);
  if (!Number.isFinite(base) || base < 0) return null;

  const suffix = match[2];
  let multiplier = 1;
  if (suffix === 'cr') multiplier = 10000000;
  else if (suffix === 'l' || suffix === 'lakh') multiplier = 100000;
  else if (suffix === 'k') multiplier = 1000;

  const result = base * multiplier;
  return Number.isFinite(result) && result >= 0 ? result : null;
}

/**
 * Parse input date string (e.g. DD/MM/YYYY or YYYY-MM-DD) into YYYY-MM-DD for PostgreSQL
 * with strict calendar & leap-year validation and Asia/Kolkata timezone normalization.
 */
export function parseDateInput(value: string): string | null {
  return parseStrictDateInput(value);
}

/**
 * Transform PostgreSQL row into UI SiteItem model
 */
export function transformSiteRow(row: SiteRow): SiteItem {
  return {
    id: row.id,
    name: row.name,
    location: row.location,
    type: (row.type as SiteType) || 'Residential',
    progress: Number(row.progress) || 0,
    status: normalizeSiteStatus(row.status),
    startDate: row.start_date ?? undefined,
    expectedCompletion: row.expected_completion ?? undefined,
    budget: row.budget !== null ? formatSiteBudget(row.budget) : undefined,
    imageUrl: (row as { image_url?: string | null }).image_url ?? undefined,
    coverImagePath: (row as { cover_image_path?: string | null }).cover_image_path ?? undefined,
  };
}

/**
 * Convert raw database errors into user-friendly message strings
 */
export function formatDatabaseError(error: unknown, fallback: string): string {
  return parseAppError(error, fallback).message;
}

async function resolveCurrentUserId(fallbackUserId?: string): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession();
    const sessionUserId = data.session?.user?.id || '';
    if (fallbackUserId && sessionUserId && fallbackUserId !== sessionUserId) {
      return '';
    }
    return sessionUserId || fallbackUserId || '';
  } catch {
    return '';
  }
}

export interface SitesFetchResult {
  data: SiteRow[];
  isCached: boolean;
  cachedAt: string | null;
  isPartialCache?: boolean;
  totalCount?: number;
}

/**
 * Fetch all active (non-deleted) sites with offline cache fallback
 */
export const SITE_COLUMNS =
  'id, owner_id, name, location, type, progress, status, start_date, expected_completion, budget, cover_image_path, created_at, updated_at, deleted_at';

export interface SitesPageResult {
  items: SiteRow[];
  nextCursor: { createdAt: string; id: string } | null;
  hasMore: boolean;
  totalCount?: number;
}

export type SiteStatusFilter = 'All' | 'In Progress' | 'Completed' | 'On Hold' | (string & {});

/**
 * Fetch a deterministic cursor-paginated page of active sites.
 */
export async function getSitesPage(params?: {
  cursorCreatedAt?: string;
  cursorId?: string;
  limit?: number;
  statusFilter?: SiteStatusFilter;
  searchQuery?: string;
}): Promise<SitesPageResult> {
  const pageSize = Math.max(1, Math.min(params?.limit ?? 20, 100));
  const isFirstPage = !(params?.cursorCreatedAt && params?.cursorId);
  let query = supabase
    .from('sites')
    .select(SITE_COLUMNS, isFirstPage ? { count: 'exact' } : undefined)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(pageSize + 1);

  if (params?.statusFilter && params.statusFilter !== 'All') {
    const normalizedFilter =
      params.statusFilter === 'Active' ? 'In Progress' : normalizeSiteStatus(params.statusFilter);
    if (normalizedFilter === 'In Progress') {
      query = query.in('status', [...IN_PROGRESS_DB_STATUSES]);
    } else {
      query = query.eq('status', normalizedFilter);
    }
  }

  const orSearch = buildIlikeOr(['name', 'location', 'type', 'status'], params?.searchQuery ?? '');
  if (orSearch) {
    query = query.or(orSearch);
  }

  if (params?.cursorCreatedAt && params?.cursorId) {
    query = query.or(
      `created_at.lt.${params.cursorCreatedAt},and(created_at.eq.${params.cursorCreatedAt},id.lt.${params.cursorId})`,
    );
  }

  const { data, error, count } = await query;
  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to fetch sites page.'));
  }

  const rows = (data ?? []) as SiteRow[];
  const hasMore = rows.length > pageSize;
  const items = hasMore ? rows.slice(0, pageSize) : rows;
  const last = items[items.length - 1];
  return {
    items,
    hasMore,
    nextCursor: hasMore && last ? { createdAt: last.created_at, id: last.id } : null,
    totalCount: typeof count === 'number' ? count : undefined,
  };
}

export async function getSitesWithCache(userId?: string, forceRefresh = false): Promise<SitesFetchResult> {
  const currentUserId = await resolveCurrentUserId(userId);
  if (forceRefresh) {
    await networkStatus.refresh();
  }
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    return getWithShortTtl(
      currentUserId,
      'sites_list',
      10_000,
      async () => {
        try {
          const startEpoch = getMutationEpoch(currentUserId, 'sites');
          let sitesData = await fetchAllSupabasePages<SiteRow>(() =>
            supabase
              .from('sites')
              .select(SITE_COLUMNS)
              .is('deleted_at', null)
              .order('created_at', { ascending: false })
              .order('id', { ascending: false }),
          );

          networkStatus.confirmSupabaseReachable?.();
          if (currentUserId) {
            const pendingDeletes = offlineQueue.getPendingDeleteIds
              ? await offlineQueue.getPendingDeleteIds(currentUserId, 'sites')
              : new Set<string>();
            if (pendingDeletes.size > 0) {
              sitesData = sitesData.filter((s) => !pendingDeletes.has(s.id));
            }
            if (getMutationEpoch(currentUserId, 'sites') === startEpoch) {
              await offlineStorage.set(currentUserId, 'sites_list', sitesData);
            } else {
              const newerCached = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
              if (newerCached?.data) {
                sitesData = newerCached.data;
              }
            }
          }
          return { data: sitesData, isCached: false, cachedAt: null };
        } catch (err) {
          if (__DEV__) {
            console.warn('[sites] Remote fetch failed, checking cache:', err);
          }
          // If network fails, attempt cache fallback
          if (currentUserId) {
            const cached = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
            if (cached && cached.data) {
              return {
                data: cached.data,
                isCached: true,
                cachedAt: cached.cachedAt,
                isPartialCache: Boolean(cached.isTruncated),
                totalCount: cached.totalCount,
              };
            }
          }
          throw new Error(formatDatabaseError(err, 'Failed to fetch sites from database.'));
        }
      },
      forceRefresh || dataSync.isStale('sites'),
    );
  }

  // Currently offline
  if (currentUserId) {
    const cached = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
    if (cached && cached.data) {
      return {
        data: cached.data,
        isCached: true,
        cachedAt: cached.cachedAt,
        isPartialCache: Boolean(cached.isTruncated),
        totalCount: cached.totalCount,
      };
    }
  }

  throw new Error('Unable to connect. No cached sites available offline.');
}

/**
 * Fetch all active sites (backwards-compatible array return)
 */
export async function getSites(userId?: string): Promise<SiteRow[]> {
  const res = await getSitesWithCache(userId);
  return res.data;
}

/**
 * Fetch a single active site by UUID with offline cache fallback
 */
export async function getSiteById(id: string, userId?: string, forceRefresh = false): Promise<SiteRow | null> {
  const currentUserId = await resolveCurrentUserId(userId);
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    return getWithShortTtl(
      currentUserId,
      `site_${id}`,
      10_000,
      async () => {
        try {
          const { data, error } = await supabase
            .from('sites')
            .select(SITE_COLUMNS)
            .eq('id', id)
            .is('deleted_at', null)
            .maybeSingle();

          if (error) throw error;
          if (data && currentUserId) {
            await offlineStorage.set(currentUserId, `site_${id}`, data);
          }
          return data;
        } catch (err) {
          if (currentUserId) {
            const cached = await offlineStorage.get<SiteRow>(currentUserId, `site_${id}`);
            if (cached) return cached.data;
          }
          throw new Error(formatDatabaseError(err, 'Failed to fetch site details.'));
        }
      },
      forceRefresh || dataSync.isStale('sites'),
    );
  }

  // Offline
  if (currentUserId) {
    const cached = await offlineStorage.get<SiteRow>(currentUserId, `site_${id}`);
    if (cached) return cached.data;

    // Check in cached sites list
    const cachedList = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
    if (cachedList && cachedList.data) {
      const match = cachedList.data.find((s) => s.id === id);
      if (match) return match;
    }
  }

  throw new Error('Unable to connect to fetch site details.');
}

/**
 * Insert a new site into the database or durable offline queue
 */
export async function createSite(params: CreateSiteParams, userId?: string): Promise<SiteRow> {
  const parsedStartDate = params.startDate && params.startDate.trim() ? parseDateInput(params.startDate) : null;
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
  const parsedBudget = params.budget && params.budget.trim() ? parseBudgetInput(params.budget) : null;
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
    // Offline: queue mutation & update cache immediately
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

      // Update cached sites list
      const cached = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
      const currentList = cached?.data || [];
      await offlineStorage.set(currentUserId, 'sites_list', [optimisticRow, ...currentList]);
      await offlineStorage.set(currentUserId, `site_${siteId}`, optimisticRow);
    }

    dataSync.notify({ entity: 'sites', action: 'create', payload: optimisticRow });
    return optimisticRow;
  }

  // Online: execute via Supabase upsert
  try {
    const { data, error } = await supabase
      .from('sites')
      .upsert(insertPayload, { onConflict: 'id' })
      .select()
      .single();

    if (error) throw error;

    if (currentUserId) {
      const cached = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
      const currentList = cached?.data || [];
      const updatedList = [data, ...currentList.filter((s) => s.id !== data.id)];
      await offlineStorage.set(currentUserId, 'sites_list', updatedList);
      await offlineStorage.set(currentUserId, `site_${data.id}`, data);
    }

    dataSync.notify({ entity: 'sites', action: 'create', payload: data });
    return data;
  } catch (err: any) {
    const isNetwork =
      err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout');

    if (isNetwork && currentUserId) {
      // Graceful fallback to durable queue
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
    parsedStartDate = params.startDate && params.startDate.trim() ? parseDateInput(params.startDate) : null;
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
    ...(params.expectedCompletion !== undefined ? { expected_completion: parsedExpectedCompletion } : {}),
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

  if (!isConnected && currentUserId) {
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
    return;
  }

  const rpcClient = supabase as unknown as {
    rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ error: { code?: string; message?: string } | null }>;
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
          (errMsg.includes('Could not find the function') && errMsg.includes('soft_delete_site_atomic')) ||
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
    const isNetwork =
      err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout');

    if (isNetwork && currentUserId) {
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
      return;
    }

    throw new Error(formatDatabaseError(err, 'Failed to delete site.'));
  }
}

