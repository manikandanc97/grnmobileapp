import { supabase } from '@/lib/supabase';
import { Database, MaterialRow, SiteRow } from '@/types/database';
import { formatDatabaseError } from '@/lib/errorHandler';
import { MaterialItem, MaterialCategory, MaterialUnit, MaterialStatus } from '@/types/dashboard';
import { dataSync } from '@/lib/dataSync';
import { fetchAllSupabasePages, getMutationEpoch, getWithShortTtl } from '@/lib/requestCache';
import { resolveMaterialTotalCost } from '@/lib/finance';
import { offlineStorage } from './offlineStorage';
import { offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';

export function buildIlikeOr(columns: string[], rawQuery: string): string | null {
  const safe = rawQuery.trim().replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!safe) return null;
  return columns.map((col) => `${col}.ilike.%${safe}%`).join(',');
}

export type MaterialInsert = Database['public']['Tables']['materials']['Insert'];
export type MaterialUpdate = Database['public']['Tables']['materials']['Update'];

export interface CreateMaterialParams {
  id?: string;
  site_id: string;
  name: string;
  category: MaterialCategory;
  quantity: number;
  unit: MaterialUnit;
  status: MaterialStatus;
  used?: number;
  received?: number;
  unit_price?: number;
  total_cost?: number;
  supplier?: string;
  remarks?: string;
  purchase_date?: string;
  created_at?: string;
}

export function transformMaterialRow(row: MaterialRow & { sites?: { name: string } | { name: string }[] | null }): MaterialItem {
  // Handle Supabase joining returning array vs object depending on relationship (though many-to-one returns object)
  const siteName = Array.isArray(row.sites) 
    ? row.sites[0]?.name 
    : row.sites?.name;

  const rawQty = Number(row.quantity);
  const qty = Number.isFinite(rawQty) ? rawQty : 0;
  const rawPrice = Number(row.unit_price);
  const unitPrice = Number.isFinite(rawPrice) ? rawPrice : 0;
  const totalCost = resolveMaterialTotalCost(row.total_cost, qty, unitPrice);
  const rawUsed = Number(row.used);
  const used = Number.isFinite(rawUsed) ? rawUsed : 0;
  const rawReceived = row.received !== null && row.received !== undefined ? Number(row.received) : NaN;
  const received = Number.isFinite(rawReceived) ? rawReceived : 0;

  return {
    id: row.id,
    name: row.name,
    category: row.category as MaterialCategory,
    siteId: row.site_id,
    siteName: siteName || 'Unknown Site',
    quantity: qty,
    unit: row.unit as MaterialUnit,
    status: row.status as MaterialStatus,
    used,
    received,
    unitPrice,
    totalCost,
    supplier: row.supplier ?? undefined,
    remarks: row.remarks ?? undefined,
    purchaseDate: row.purchase_date ?? undefined,
    lastUpdated: new Date(row.last_updated || row.updated_at).toLocaleDateString(),
    createdAt: row.created_at,
  };
}

export async function resolveUserId(userId?: string): Promise<string> {
  try {
    const authApi = (supabase as unknown as { auth?: { getSession?: () => Promise<{ data?: { session?: { user?: { id?: string } } } }> } })?.auth;
    if (!authApi?.getSession) return userId || '';
    const { data } = await authApi.getSession();
    const sessionUserId = data?.session?.user?.id || '';
    if (userId && sessionUserId && userId !== sessionUserId) {
      return '';
    }
    return sessionUserId || userId || '';
  } catch {
    return '';
  }
}

export interface MaterialsFetchResult {
  data: MaterialItem[];
  isCached: boolean;
  cachedAt: string | null;
  isPartialCache?: boolean;
  totalCount?: number;
}

async function filterCachedMaterialsByActiveSites(
  userId: string,
  items: any[],
): Promise<any[]> {
  try {
    const [sitesCached, pendingDeletes] = await Promise.all([
      offlineStorage.get<SiteRow[]>(userId, 'sites_list'),
      offlineQueue.getPendingDeleteIds ? offlineQueue.getPendingDeleteIds(userId, 'materials') : Promise.resolve(new Set<string>()),
    ]);
    let filtered = items;
    if (pendingDeletes.size > 0) {
      filtered = filtered.filter((m) => !pendingDeletes.has(m.id));
    }
    if (!sitesCached || !Array.isArray(sitesCached.data)) {
      return filtered;
    }
    const activeSiteIds = new Set(
      sitesCached.data.filter((s) => !s.deleted_at).map((s) => s.id),
    );
    return filtered.filter((m) => activeSiteIds.has(m.site_id));
  } catch {
    return items;
  }
}

export async function upsertMaterialInOfflineCaches(userId: string, rawRow: any): Promise<void> {
  if (!userId || !rawRow?.id) return;
  try {
    await offlineStorage.set(userId, `material_${rawRow.id}`, rawRow);
    const listKeys = new Set<string>(['materials_all']);
    if (rawRow.site_id) {
      listKeys.add(`materials_${rawRow.site_id}`);
    }
    await Promise.all(
      Array.from(listKeys).map(async (key) => {
        const cached = await offlineStorage.get<any[]>(userId, key);
        const list = Array.isArray(cached?.data) ? cached.data : [];
        const idx = list.findIndex((item) => item?.id === rawRow.id);
        const nextList = idx >= 0
          ? list.map((item) => (item?.id === rawRow.id ? { ...item, ...rawRow } : item))
          : [rawRow, ...list];
        await offlineStorage.set(userId, key, nextList);
      }),
    );
  } catch {
    // Non-fatal cache sync error
  }
}

export async function removeMaterialFromOfflineCaches(userId: string, id: string, siteId?: string): Promise<void> {
  if (!userId || !id) return;
  try {
    await offlineStorage.remove(userId, `material_${id}`);
    const listKeys = new Set<string>(['materials_all']);
    if (siteId) {
      listKeys.add(`materials_${siteId}`);
    }
    await Promise.all(
      Array.from(listKeys).map(async (key) => {
        const cached = await offlineStorage.get<any[]>(userId, key);
        if (!cached?.data || !Array.isArray(cached.data)) return;
        await offlineStorage.set(
          userId,
          key,
          cached.data.filter((item) => item?.id !== id),
        );
      }),
    );
  } catch {
    // Non-fatal cache cleanup error
  }
}

export const MATERIAL_COLUMNS =
  'id, owner_id, site_id, name, category, quantity, unit, status, used, received, unit_price, total_cost, supplier, remarks, purchase_date, last_updated, created_at, updated_at, deleted_at';
export const MATERIAL_MOVEMENT_COLUMNS =
  'id, owner_id, site_id, material_name, unit, movement_type, quantity, movement_date, remarks, created_at, updated_at';

export interface MaterialsPageResult {
  items: MaterialItem[];
  nextCursor: { createdAt: string; id: string } | null;
  hasMore: boolean;
}

/**
 * Fetch a deterministic cursor-paginated page of active materials, reconciled with pending offline operations.
 */
export async function getMaterialsPage(params?: {
  siteId?: string;
  userId?: string;
  category?: string;
  searchQuery?: string;
  cursorCreatedAt?: string;
  cursorId?: string;
  limit?: number;
}): Promise<MaterialsPageResult> {
  const currentUserId = await resolveUserId(params?.userId);
  const pageSize = Math.max(1, Math.min(params?.limit ?? 20, 100));
  let query = supabase
    .from('materials')
    .select(`${MATERIAL_COLUMNS}, sites!inner(name, deleted_at)`)
    .is('deleted_at', null)
    .is('sites.deleted_at', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(pageSize + 1);

  if (params?.siteId) {
    query = query.eq('site_id', params.siteId);
  }
  if (params?.category && params.category !== 'All') {
    const cleanCategory = String(params.category)
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleanCategory) {
      query = query.ilike('category', cleanCategory);
    }
  }
  const orSearch = buildIlikeOr(['name', 'category', 'supplier'], params?.searchQuery ?? '');
  if (orSearch) {
    query = query.or(orSearch);
  }
  if (params?.cursorCreatedAt && params?.cursorId) {
    query = query.or(
      `created_at.lt.${params.cursorCreatedAt},and(created_at.eq.${params.cursorCreatedAt},id.lt.${params.cursorId})`,
    );
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to fetch materials page.'));
  }

  let rows = ((data ?? []) as any[]);
  const hasMore = rows.length > pageSize;
  rows = hasMore ? rows.slice(0, pageSize) : rows;

  if (currentUserId) {
    const pendingDeletes = offlineQueue.getPendingDeleteIds
      ? await offlineQueue.getPendingDeleteIds(currentUserId, 'materials')
      : new Set<string>();
    if (pendingDeletes.size > 0) {
      rows = rows.filter((m) => !pendingDeletes.has(m.id));
    }
    // Prepend pending offline creates on the first page
    if (!params?.cursorCreatedAt && typeof offlineQueue.getQueue === 'function') {
      const queue = await offlineQueue.getQueue(currentUserId);
      const pendingCreates = queue
        .filter(
          (op) =>
            op.entity_type === 'materials' &&
            op.operation_type === 'create' &&
            (!params?.siteId || op.parent_id === params.siteId),
        )
        .map((op) => ({
          ...op.payload,
          id: op.entity_id,
          owner_id: op.owner_id,
          created_at: op.created_at,
          updated_at: op.created_at,
          last_updated: op.created_at,
          sites: { name: 'Site' },
        }));
      const seenIds = new Set(rows.map((r) => r.id));
      rows = [...pendingCreates.filter((c) => !seenIds.has(c.id)), ...rows];
    }
  }

  const items = rows.map(transformMaterialRow);
  const lastRaw = rows[rows.length - 1];
  return {
    items,
    hasMore,
    nextCursor: hasMore && lastRaw ? { createdAt: lastRaw.created_at, id: lastRaw.id } : null,
  };
}

export async function getMaterialsWithCache(
  siteId?: string,
  userId?: string,
  forceRefresh = false,
): Promise<MaterialsFetchResult> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `materials_${siteId || 'all'}`;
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
          const startEpoch = getMutationEpoch(currentUserId, 'materials');
          let rawItems = await fetchAllSupabasePages<any>(() => {
            let query = supabase
              .from('materials')
              .select(`${MATERIAL_COLUMNS}, sites!inner(name, deleted_at)`)
              .is('deleted_at', null)
              .is('sites.deleted_at', null)
              .order('created_at', { ascending: false })
              .order('id', { ascending: false });

            if (siteId) {
              query = query.eq('site_id', siteId);
            }
            return query;
          });

          networkStatus.confirmSupabaseReachable?.();
          if (currentUserId) {
            const pendingDeletes = offlineQueue.getPendingDeleteIds
              ? await offlineQueue.getPendingDeleteIds(currentUserId, 'materials')
              : new Set<string>();
            if (pendingDeletes.size > 0) {
              rawItems = rawItems.filter((m) => !pendingDeletes.has(m.id));
            }
            if (getMutationEpoch(currentUserId, 'materials') === startEpoch) {
              await offlineStorage.set(currentUserId, cacheKey, rawItems);
            } else {
              const newerCached = await offlineStorage.get<any[]>(currentUserId, cacheKey);
              if (newerCached?.data) {
                rawItems = await filterCachedMaterialsByActiveSites(currentUserId, newerCached.data);
              }
            }
          }
          return {
            data: rawItems.map(transformMaterialRow),
            isCached: false,
            cachedAt: null,
          };
        } catch (err) {
          if (__DEV__) {
            console.warn('[materials] Remote fetch failed, trying cache:', err);
          }
          if (currentUserId) {
            const cached = await offlineStorage.get<any[]>(currentUserId, cacheKey);
            if (cached && cached.data) {
              const scoped = await filterCachedMaterialsByActiveSites(currentUserId, cached.data);
              return {
                data: scoped.map(transformMaterialRow),
                isCached: true,
                cachedAt: cached.cachedAt,
                isPartialCache: Boolean(cached.isTruncated),
                totalCount: cached.totalCount,
              };
            }
          }
          throw new Error(formatDatabaseError(err, 'Failed to fetch materials from database.'));
        }
      },
      forceRefresh || dataSync.isStale('materials'),
    );
  }

  // Offline
  if (currentUserId) {
    const cached = await offlineStorage.get<any[]>(currentUserId, cacheKey);
    if (cached && cached.data) {
      const scoped = await filterCachedMaterialsByActiveSites(currentUserId, cached.data);
      return {
        data: scoped.map(transformMaterialRow),
        isCached: true,
        cachedAt: cached.cachedAt,
      };
    }
  }

  throw new Error('Unable to connect. No cached materials available.');
}

export async function getMaterials(siteId?: string, userId?: string): Promise<MaterialItem[]> {
  const res = await getMaterialsWithCache(siteId, userId);
  return res.data;
}

export async function getMaterialById(id: string, userId?: string): Promise<MaterialItem | null> {
  const currentUserId = await resolveUserId(userId);
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    try {
      const { data, error } = await supabase
        .from('materials')
        .select('*, sites!inner(name, deleted_at)')
        .eq('id', id)
        .is('deleted_at', null)
        .is('sites.deleted_at', null)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;

      if (currentUserId) {
        await offlineStorage.set(currentUserId, `material_${id}`, data);
      }
      return transformMaterialRow(data);
    } catch (err) {
      if (currentUserId) {
        const cached = await offlineStorage.get<any>(currentUserId, `material_${id}`);
        if (cached && cached.data) {
          return transformMaterialRow(cached.data);
        }
      }
      throw new Error(formatDatabaseError(err, 'Failed to fetch material details.'));
    }
  }

  // Offline
  if (currentUserId) {
    const cached = await offlineStorage.get<any>(currentUserId, `material_${id}`);
    if (cached && cached.data) {
      return transformMaterialRow(cached.data);
    }
  }

  throw new Error('Unable to connect to fetch material details.');
}

