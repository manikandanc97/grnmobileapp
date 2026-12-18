import { formatDatabaseError } from '@/lib/errorHandler';
import { supabase } from '@/lib/supabase';
import { SiteRow } from '@/types/database';
import { IN_PROGRESS_DB_STATUSES, normalizeSiteStatus } from '@/lib/siteStatus';
import { dataSync } from '@/lib/dataSync';
import {
  fetchAllSupabasePages,
  getMutationEpoch,
  getWithShortTtl,
  peekShortTtl,
  primeShortTtl,
} from '@/lib/requestCache';
import { offlineStorage } from './offlineStorage';
import { resolveUserId as resolveCurrentUserId } from '@/lib/supabaseHelpers';
import { offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';
import {
  SITE_COLUMNS,
  type SitesFetchResult,
  type SitesPageResult,
  type SiteStatusFilter,
} from './siteTransformers';

function buildIlikeOr(columns: string[], rawQuery: string): string | null {
  const safe = rawQuery.trim().replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!safe) return null;
  return columns.map((col) => `${col}.ilike.%${safe}%`).join(',');
}

function hasVerifiedSiteDetailFields(row: SiteRow | null | undefined, ownerId: string): row is SiteRow {
  return Boolean(
    row &&
      row.owner_id === ownerId &&
      typeof row.id === 'string' &&
      row.id.trim().length > 0 &&
      typeof row.name === 'string' &&
      row.name.trim().length > 0 &&
      typeof row.status === 'string' &&
      row.status.trim().length > 0 &&
      typeof row.created_at === 'string' &&
      row.created_at.length > 0 &&
      !row.deleted_at,
  );
}

/**
 * Fetch a deterministic cursor-paginated page of active sites.
 */
export async function getSitesPage(params?: {
  cursorCreatedAt?: string;
  cursorId?: string;
  limit?: number;
  statusFilter?: SiteStatusFilter;
  searchQuery?: string;
  userId?: string;
}): Promise<SitesPageResult> {
  const currentUserId = params?.userId ?? (await resolveCurrentUserId().catch(() => ''));
  const startEpoch = currentUserId ? getMutationEpoch(currentUserId, 'sites') : 0;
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

  if (currentUserId && getMutationEpoch(currentUserId, 'sites') === startEpoch) {
    for (const row of items) {
      if (hasVerifiedSiteDetailFields(row, currentUserId)) {
        offlineStorage.setMemory(currentUserId, `site_${row.id}`, row);
        primeShortTtl(currentUserId, `site_${row.id}`, row, 10_000);
      }
    }
  }

  return {
    items,
    hasMore,
    nextCursor: hasMore && last ? { createdAt: last.created_at, id: last.id } : null,
    totalCount: typeof count === 'number' ? count : undefined,
  };
}

export async function getSitesWithCache(
  userId?: string,
  forceRefresh = false,
): Promise<SitesFetchResult> {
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
 * Fetch a single active site by UUID with offline cache fallback
 */
export async function getSiteById(
  id: string,
  userId?: string,
  forceRefresh = false,
): Promise<SiteRow | null> {
  const currentUserId = await resolveCurrentUserId(userId);
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    if (!forceRefresh && !dataSync.isStale('sites') && currentUserId) {
      const freshList = peekShortTtl<SitesFetchResult>(currentUserId, 'sites_list');
      const listMatch = freshList?.data?.find((s) => s.id === id);
      if (
        listMatch &&
        listMatch.owner_id === currentUserId &&
        !listMatch.deleted_at &&
        typeof listMatch.name === 'string' &&
        listMatch.name.trim().length > 0
      ) {
        return listMatch;
      }
    }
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

    const cachedList = await offlineStorage.get<SiteRow[]>(currentUserId, 'sites_list');
    if (cachedList && cachedList.data) {
      const match = cachedList.data.find((s) => s.id === id);
      if (match) return match;
    }
  }

  throw new Error('Unable to connect to fetch site details.');
}
