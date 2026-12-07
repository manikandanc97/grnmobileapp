import { supabase } from '@/lib/supabase';
import { Database, MaterialRow, MaterialMovementRow, SiteRow } from '@/types/database';
import { formatDatabaseError } from './sites';
import { MaterialItem, MaterialCategory, MaterialUnit, MaterialStatus } from '@/types/dashboard';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, fetchAllSupabasePages, getMutationEpoch, getWithShortTtl, invalidateRequestCache } from '@/lib/requestCache';

import { calculateMaterialCost, resolveMaterialTotalCost } from '@/lib/finance';
import { getTodayLocalDateStr } from '@/lib/dateUtils';
import { createNotification } from './notifications';
import { offlineStorage } from './offlineStorage';
import { offlineQueue, generateUUID } from './offlineQueue';
import { networkStatus } from './networkStatus';

function buildIlikeOr(columns: string[], rawQuery: string): string | null {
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

async function resolveUserId(userId?: string): Promise<string> {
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
    query = query.ilike('category', normalizeMaterialCategory(params.category));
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

export function normalizeMaterialCategory(raw: string): string {
  const normalized = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized || normalized.length < 2) {
    throw new Error('Material category must be at least 2 characters.');
  }
  if (normalized.length > 40) {
    throw new Error('Material category must be 40 characters or less.');
  }
  return normalized;
}

export async function createMaterial(params: CreateMaterialParams, userId?: string): Promise<MaterialItem> {
  const currentUserId = await resolveUserId(userId);
  const normalizedCategory = normalizeMaterialCategory(params.category) as MaterialCategory;
  if (!Number.isFinite(params.quantity) || params.quantity < 0) {
    throw new Error('Material quantity must be a valid non-negative number.');
  }
  if (params.used !== undefined && (!Number.isFinite(params.used) || params.used < 0)) {
    throw new Error('Used quantity must be a valid non-negative number.');
  }
  if (params.unit_price !== undefined && (!Number.isFinite(params.unit_price) || params.unit_price < 0)) {
    throw new Error('Unit price must be a valid non-negative number.');
  }
  if (params.total_cost !== undefined && (!Number.isFinite(params.total_cost) || params.total_cost < 0)) {
    throw new Error('Total cost must be a valid non-negative number.');
  }
  const materialId = params.id?.trim() || generateUUID();

  const insertPayload: MaterialInsert = {
    id: materialId,
    site_id: params.site_id,
    name: params.name.trim(),
    category: normalizedCategory,
    quantity: params.quantity,
    unit: params.unit,
    status: params.status,
    used: params.used ?? 0,
    received: params.received ?? params.quantity,
    unit_price: params.unit_price ?? 0,
    total_cost: params.total_cost ?? 0,
    ...(params.supplier ? { supplier: params.supplier.trim() } : {}),
    ...(params.remarks ? { remarks: params.remarks.trim() } : {}),
    ...(params.purchase_date ? { purchase_date: params.purchase_date } : {}),
    ...(params.created_at ? { created_at: params.created_at } : {}),
  };

  const isConnected = networkStatus.getNetworkState().isConnected;

  if (!isConnected && currentUserId) {
    const optimisticRow: any = {
      ...insertPayload,
      id: materialId,
      owner_id: currentUserId,
      created_at: params.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_updated: new Date().toISOString(),
      sites: { name: 'Site' },
    };

    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'materials',
      entity_id: materialId,
      operation_type: 'create',
      payload: insertPayload,
      parent_id: params.site_id,
    });

    const transformed = transformMaterialRow(optimisticRow);

    await upsertMaterialInOfflineCaches(currentUserId, optimisticRow);
    invalidateRequestCache('materials_');
    invalidateRequestCache('dashboard_');

    dataSync.notify({ entity: 'materials', action: 'create', payload: transformed });
    return transformed;
  }

  try {
    let { data, error } = await supabase
      .from('materials')
      .upsert(insertPayload, { onConflict: 'id' })
      .select('*, sites(name)')
      .single();

    if (error && (String(error.code) === '42703' || String(error.code) === 'PGRST204')) {
      const legacyPayload = { ...insertPayload };
      delete legacyPayload.supplier;
      delete legacyPayload.remarks;
      delete legacyPayload.purchase_date;
      const retry = await supabase
        .from('materials')
        .upsert(legacyPayload, { onConflict: 'id' })
        .select('*, sites(name)')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) throw error || new Error('Failed to save material.');

    const created = transformMaterialRow(data);
    if (currentUserId) {
      await upsertMaterialInOfflineCaches(currentUserId, data);
    }

    dataSync.notify({ entity: 'materials', action: 'create', payload: created });

    createNotification({
      title: 'New Material Added',
      message: `${created.name} (${created.quantity} ${created.unit}) added to ${created.siteName}`,
      type: 'material',
      site_id: created.siteId,
    }).catch(() => {});

    return created;
  } catch (err: any) {
    const isNetwork =
      err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout');

    if (isNetwork && currentUserId) {
      const optimisticRow: any = {
        ...insertPayload,
        id: materialId,
        owner_id: currentUserId,
        created_at: params.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
        last_updated: new Date().toISOString(),
        sites: { name: 'Site' },
      };

      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'materials',
        entity_id: materialId,
        operation_type: 'create',
        payload: insertPayload,
        parent_id: params.site_id,
      });

      const transformed = transformMaterialRow(optimisticRow);

      await upsertMaterialInOfflineCaches(currentUserId, optimisticRow);
      invalidateRequestCache('materials_');
      invalidateRequestCache('dashboard_');

      dataSync.notify({ entity: 'materials', action: 'create', payload: transformed });
      return transformed;
    }

    throw new Error(formatDatabaseError(err, 'Failed to create new material.'));
  }
}

async function findExistingMaterialRaw(id: string, userId: string, siteId?: string): Promise<any | null> {
  if (userId) {
    const single = await offlineStorage.get<any>(userId, `material_${id}`);
    if (single?.data) return single.data;

    const listKeys = siteId ? [`materials_${siteId}`, 'materials_all'] : ['materials_all'];
    for (const key of listKeys) {
      const listCached = await offlineStorage.get<any[]>(userId, key);
      const found = listCached?.data?.find((item) => item?.id === id);
      if (found) return found;
    }
  }

  if (networkStatus.getNetworkState().isConnected) {
    try {
      const { data, error } = await supabase
        .from('materials')
        .select('*, sites!inner(name, deleted_at)')
        .eq('id', id)
        .is('deleted_at', null)
        .maybeSingle();
      if (!error && data) {
        if (userId) {
          await offlineStorage.set(userId, `material_${id}`, data);
        }
        return data;
      }
    } catch {
      // Fall through to null if unavailable
    }
  }
  return null;
}

async function validateMaterialUpdateAgainstStock(
  id: string,
  existingRaw: any,
  params: Partial<CreateMaterialParams>,
  userId: string,
): Promise<void> {
  if (!existingRaw) return;
  const existing = transformMaterialRow(existingRaw);
  const nextSiteId = params.site_id ?? existing.siteId;
  const nextName = params.name !== undefined ? params.name.trim() : existing.name;
  const nextUnit = params.unit ?? existing.unit;
  const nextQty = params.quantity !== undefined ? params.quantity : existing.quantity;
  const nextUsed = params.used !== undefined ? params.used : existing.used;
  const nextReceived =
    params.received !== undefined
      ? params.received
      : params.quantity !== undefined && existing.received === existing.quantity
        ? params.quantity
        : existing.received;

  if (nextUsed > nextQty + nextReceived) {
    throw new Error(
      `Used quantity (${nextUsed} ${nextUnit}) cannot exceed total stock (${nextQty + nextReceived} ${nextUnit}).`,
    );
  }

  const sameGroup =
    nextSiteId === existing.siteId &&
    nextName.trim().toLowerCase() === existing.name.trim().toLowerCase() &&
    nextUnit.trim().toLowerCase() === existing.unit.trim().toLowerCase();

  const qtyReduced = nextQty < existing.quantity;
  const usedIncreased = nextUsed > existing.used;

  if (!qtyReduced && !usedIncreased && sameGroup) {
    return;
  }

  let siteMaterials: MaterialItem[] = [];
  let siteMovements: MaterialMovementRow[] = [];
  const [matsRes, mvsRes] = await Promise.all([
    getMaterialsWithCache(existing.siteId, userId, true),
    getMaterialMovements(existing.siteId, userId, true, true),
  ]);
  if (!matsRes || !Array.isArray(matsRes.data) || !Array.isArray(mvsRes)) {
    throw new Error('Unable to verify current stock levels. Please check your connection and try again.');
  }
  siteMaterials = matsRes.data;
  siteMovements = mvsRes;

  const normName = existing.name.trim().toLowerCase();
  const normUnit = existing.unit.trim().toLowerCase();

  let otherPurchased = 0;
  let otherLegacyUsed = 0;
  for (const m of siteMaterials) {
    if (m.id === id) continue;
    if (
      m.siteId === existing.siteId &&
      m.name.trim().toLowerCase() === normName &&
      m.unit.trim().toLowerCase() === normUnit
    ) {
      otherPurchased += Number.isFinite(Number(m.quantity)) ? Number(m.quantity) : 0;
      otherLegacyUsed += Number.isFinite(Number(m.used)) ? Number(m.used) : 0;
    }
  }

  let mvUsed = 0;
  let mvAdded = 0;
  for (const mv of siteMovements) {
    if (
      mv.site_id === existing.siteId &&
      mv.material_name.trim().toLowerCase() === normName &&
      mv.unit.trim().toLowerCase() === normUnit
    ) {
      const q = Number(mv.quantity);
      const safeQ = Number.isFinite(q) ? q : 0;
      if (mv.movement_type === 'USAGE') {
        mvUsed += safeQ;
      } else if (mv.movement_type === 'RETURN' || mv.movement_type === 'ADJUSTMENT') {
        mvAdded += safeQ;
      }
    }
  }

  if (sameGroup) {
    const netStock = otherPurchased + nextQty + mvAdded - (otherLegacyUsed + nextUsed + mvUsed);
    if (netStock < 0) {
      const totalUsed = otherLegacyUsed + nextUsed + mvUsed;
      const minQty = Math.max(0, totalUsed - (otherPurchased + mvAdded));
      throw new Error(
        `Cannot reduce quantity below ${minQty} ${existing.unit} because ${totalUsed} ${existing.unit} have already been used.`,
      );
    }
  } else {
    const remainingOldGroup = otherPurchased + mvAdded - (otherLegacyUsed + mvUsed);
    if (remainingOldGroup < 0) {
      throw new Error(
        `Cannot move or rename ${existing.name} because recorded usage exceeds the remaining stock at this site.`,
      );
    }
  }
}

export async function updateMaterial(
  id: string,
  params: Partial<CreateMaterialParams>,
  userId?: string,
): Promise<MaterialItem> {
  if (params.quantity !== undefined && (!Number.isFinite(params.quantity) || params.quantity < 0)) {
    throw new Error('Quantity cannot be negative.');
  }
  if (params.unit_price !== undefined && (!Number.isFinite(params.unit_price) || params.unit_price < 0)) {
    throw new Error('Unit price cannot be negative.');
  }
  if (params.used !== undefined && (!Number.isFinite(params.used) || params.used < 0)) {
    throw new Error('Used quantity cannot be negative.');
  }
  if (params.total_cost !== undefined && (!Number.isFinite(params.total_cost) || params.total_cost < 0)) {
    throw new Error('Total cost cannot be negative.');
  }
  const normalizedCategory =
    params.category !== undefined
      ? (normalizeMaterialCategory(params.category) as MaterialCategory)
      : undefined;
  const normalizedUpdateParams: Partial<CreateMaterialParams> =
    normalizedCategory !== undefined ? { ...params, category: normalizedCategory } : params;

  const currentUserId = await resolveUserId(userId);
  const existingRaw = await findExistingMaterialRaw(id, currentUserId, normalizedUpdateParams.site_id);
  await validateMaterialUpdateAgainstStock(id, existingRaw, normalizedUpdateParams, currentUserId);

  const existing = existingRaw ? transformMaterialRow(existingRaw) : null;
  const nextQty = params.quantity !== undefined ? params.quantity : existing?.quantity;
  const nextPrice = params.unit_price !== undefined ? params.unit_price : existing?.unitPrice;

  let resolvedTotalCost = params.total_cost;
  if (
    resolvedTotalCost === undefined &&
    (params.quantity !== undefined || params.unit_price !== undefined) &&
    nextQty !== undefined &&
    nextPrice !== undefined
  ) {
    resolvedTotalCost = calculateMaterialCost(nextQty, nextPrice);
  }

  let resolvedReceived = params.received;
  if (
    resolvedReceived === undefined &&
    params.quantity !== undefined &&
    existing &&
    existing.received === existing.quantity
  ) {
    resolvedReceived = params.quantity;
  }

  const updatePayload: MaterialUpdate = {
    ...(params.site_id ? { site_id: params.site_id } : {}),
    ...(params.name ? { name: params.name.trim() } : {}),
    ...(normalizedCategory ? { category: normalizedCategory } : {}),
    ...(params.quantity !== undefined ? { quantity: params.quantity } : {}),
    ...(params.unit ? { unit: params.unit } : {}),
    ...(params.status ? { status: params.status } : {}),
    ...(params.used !== undefined ? { used: params.used } : {}),
    ...(resolvedReceived !== undefined ? { received: resolvedReceived } : {}),
    ...(params.unit_price !== undefined ? { unit_price: params.unit_price } : {}),
    ...(resolvedTotalCost !== undefined ? { total_cost: resolvedTotalCost } : {}),
    ...(params.supplier !== undefined ? { supplier: params.supplier.trim() || null } : {}),
    ...(params.remarks !== undefined ? { remarks: params.remarks.trim() || null } : {}),
    ...(params.purchase_date !== undefined ? { purchase_date: params.purchase_date } : {}),
    updated_at: new Date().toISOString(),
    last_updated: new Date().toISOString(),
  };

  const isConnected = networkStatus.getNetworkState().isConnected;

  if (!isConnected && currentUserId) {
    bumpMutationEpoch(currentUserId, 'materials');
    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'materials',
      entity_id: id,
      operation_type: 'update',
      payload: updatePayload,
      parent_id: params.site_id || existing?.siteId,
    });

    const updatedRaw = { ...(existingRaw || {}), ...updatePayload, id };
    await upsertMaterialInOfflineCaches(currentUserId, updatedRaw);
    invalidateRequestCache('materials_', currentUserId);
    invalidateRequestCache('dashboard_', currentUserId);

    const transformed = transformMaterialRow(updatedRaw);
    dataSync.notify({ entity: 'materials', action: 'update', payload: transformed });
    return transformed;
  }

  let { data, error } = await supabase
    .from('materials')
    .update(updatePayload)
    .eq('id', id)
    .select('*, sites(name)')
    .single();

  if (error && (String(error.code) === '42703' || String(error.code) === 'PGRST204')) {
    const legacyUpdate = { ...updatePayload };
    delete legacyUpdate.supplier;
    delete legacyUpdate.remarks;
    delete legacyUpdate.purchase_date;
    const retry = await supabase
      .from('materials')
      .update(legacyUpdate)
      .eq('id', id)
      .select('*, sites(name)')
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error || !data) {
    throw new Error(formatDatabaseError(error, 'Failed to update material.'));
  }

  const updated = transformMaterialRow(data);
  if (currentUserId) {
    await upsertMaterialInOfflineCaches(currentUserId, data);
  }

  dataSync.notify({ entity: 'materials', action: 'update', payload: updated });
  return updated;
}

export async function softDeleteMaterial(id: string, userId?: string): Promise<void> {
  const currentUserId = await resolveUserId(userId);
  const existingRaw = currentUserId
    ? await findExistingMaterialRaw(id, currentUserId)
    : null;
  const siteId = existingRaw?.site_id;
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (!isConnected && currentUserId) {
    bumpMutationEpoch(currentUserId, 'materials');
    const cancelledLocal = await offlineQueue.cancelUnsyncedEntity(currentUserId, 'materials', id);
    if (!cancelledLocal) {
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'materials',
        entity_id: id,
        operation_type: 'delete',
        payload: {},
        parent_id: siteId,
      });
    }
    await removeMaterialFromOfflineCaches(currentUserId, id, siteId);
    invalidateRequestCache('materials_', currentUserId);
    invalidateRequestCache('dashboard_', currentUserId);
    dataSync.notify({ entity: 'materials', action: 'delete', payload: { id } });
    return;
  }

  try {
    let query = supabase
      .from('materials')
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
      bumpMutationEpoch(currentUserId, 'materials');
      await removeMaterialFromOfflineCaches(currentUserId, id, siteId);
      invalidateRequestCache('materials_', currentUserId);
      invalidateRequestCache('dashboard_', currentUserId);
    }

    dataSync.notify({ entity: 'materials', action: 'delete', payload: { id } });
  } catch (err: any) {
    const isNetwork =
      err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout');

    if (isNetwork && currentUserId) {
      bumpMutationEpoch(currentUserId, 'materials');
      const cancelledLocal = await offlineQueue.cancelUnsyncedEntity(currentUserId, 'materials', id);
      if (!cancelledLocal) {
        await offlineQueue.enqueue({
          owner_id: currentUserId,
          entity_type: 'materials',
          entity_id: id,
          operation_type: 'delete',
          payload: {},
          parent_id: siteId,
        });
      }
      await removeMaterialFromOfflineCaches(currentUserId, id, siteId);
      invalidateRequestCache('materials_', currentUserId);
      invalidateRequestCache('dashboard_', currentUserId);
      dataSync.notify({ entity: 'materials', action: 'delete', payload: { id } });
      return;
    }

    throw new Error(formatDatabaseError(err, 'Failed to delete material.'));
  }
}

export interface MaterialStockSummary {
  key: string;
  siteId: string;
  siteName: string;
  name: string;
  category: string;
  unit: string;
  totalPurchased: number;
  totalUsed: number;
  availableQuantity: number;
  isNegativeDeficit?: boolean;
  deficitQuantity?: number;
  latestUnitPrice: number;
  totalPurchaseCost: number;
}

export async function getMaterialMovements(
  siteId?: string,
  userId?: string,
  forceRefresh = false,
  throwOnError = false,
): Promise<MaterialMovementRow[]> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `material_movements_${siteId || 'all'}`;
  if (!networkStatus.getNetworkState().isConnected) {
    if (currentUserId) {
      const cached = await offlineStorage.get<MaterialMovementRow[]>(currentUserId, cacheKey);
      if (cached && cached.data) return cached.data;
    }
    return [];
  }

  return getWithShortTtl(
    currentUserId,
    cacheKey,
    10_000,
    async () => {
      try {
        const rows = await fetchAllSupabasePages<MaterialMovementRow>(() => {
          let query = supabase
            .from('material_movements')
            .select(MATERIAL_MOVEMENT_COLUMNS)
            .order('movement_date', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id', { ascending: false });
          if (siteId) query = query.eq('site_id', siteId);
          return query;
        });
        if (currentUserId) {
          await offlineStorage.set(currentUserId, cacheKey, rows);
        }
        return rows;
      } catch (err) {
        if (String((err as any)?.code || '') === '42P01' || String((err as any)?.message || '').includes('does not exist')) {
          return [];
        }
        if (throwOnError) {
          throw new Error(formatDatabaseError(err, 'Unable to load material movements for stock verification.'));
        }
        if (currentUserId) {
          const cached = await offlineStorage.get<MaterialMovementRow[]>(currentUserId, cacheKey);
          if (cached && cached.data) return cached.data;
        }
        return [];
      }
    },
    forceRefresh || dataSync.isStale('materials'),
  );
}

export interface MaterialMovementsPageResult {
  items: MaterialMovementRow[];
  nextCursor: { movementDate: string; createdAt: string; id: string } | null;
  hasMore: boolean;
}

/**
 * Fetch a deterministic cursor-paginated page of material movements.
 */
export async function getMaterialMovementsPage(params?: {
  siteId?: string;
  searchQuery?: string;
  cursorDate?: string;
  cursorCreatedAt?: string;
  cursorId?: string;
  limit?: number;
}): Promise<MaterialMovementsPageResult> {
  const pageSize = Math.max(1, Math.min(params?.limit ?? 20, 100));
  let query = supabase
    .from('material_movements')
    .select(MATERIAL_MOVEMENT_COLUMNS)
    .order('movement_date', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(pageSize + 1);

  if (params?.siteId) {
    query = query.eq('site_id', params.siteId);
  }
  const orSearch = buildIlikeOr(['material_name', 'movement_type', 'notes'], params?.searchQuery ?? '');
  if (orSearch) {
    query = query.or(orSearch);
  }
  if (params?.cursorDate && params?.cursorCreatedAt && params?.cursorId) {
    query = query.or(
      `movement_date.lt.${params.cursorDate},and(movement_date.eq.${params.cursorDate},created_at.lt.${params.cursorCreatedAt}),and(movement_date.eq.${params.cursorDate},created_at.eq.${params.cursorCreatedAt},id.lt.${params.cursorId})`,
    );
  }

  const { data, error } = await query;
  if (error) {
    if (String(error.code || '') === '42P01' || String(error.message || '').includes('does not exist')) {
      return { items: [], nextCursor: null, hasMore: false };
    }
    throw new Error(formatDatabaseError(error, 'Failed to fetch material movements page.'));
  }

  const rows = (data ?? []) as MaterialMovementRow[];
  const hasMore = rows.length > pageSize;
  const items = hasMore ? rows.slice(0, pageSize) : rows;
  const last = items[items.length - 1];
  return {
    items,
    hasMore,
    nextCursor:
      hasMore && last
        ? { movementDate: last.movement_date, createdAt: last.created_at, id: last.id }
        : null,
  };
}

/**
 * Fetch authoritative total material purchase cost for a site (across all pages),
 * reconciled with pending offline creates/deletes.
 */
export async function getSiteMaterialsTotalCost(siteId: string, userId?: string): Promise<number> {
  const currentUserId = await resolveUserId(userId);
  if (!networkStatus.getNetworkState().isConnected) {
    const res = await getMaterialsWithCache(siteId, currentUserId, false);
    return res.data.reduce((sum, m) => sum + resolveMaterialTotalCost(m.totalCost, m.quantity, m.unitPrice), 0);
  }

  const rows = await fetchAllSupabasePages<{ id: string; quantity: number; unit_price: number; total_cost: number | null }>(() =>
    supabase
      .from('materials')
      .select('id, quantity, unit_price, total_cost')
      .eq('site_id', siteId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false }),
  );

  let filtered = rows;
  let pendingCreateSum = 0;
  if (currentUserId) {
    const pendingDeletes = offlineQueue.getPendingDeleteIds
      ? await offlineQueue.getPendingDeleteIds(currentUserId, 'materials')
      : new Set<string>();
    if (pendingDeletes.size > 0) {
      filtered = filtered.filter((r) => !pendingDeletes.has(r.id));
    }
    if (typeof offlineQueue.getQueue === 'function') {
      const queue = await offlineQueue.getQueue(currentUserId);
      const seen = new Set(filtered.map((r) => r.id));
      for (const op of queue) {
        if (op.entity_type === 'materials' && op.operation_type === 'create' && op.parent_id === siteId && !seen.has(op.entity_id)) {
          pendingCreateSum += resolveMaterialTotalCost(op.payload?.total_cost, op.payload?.quantity, op.payload?.unit_price);
        }
      }
    }
  }

  return (
    filtered.reduce((sum, r) => sum + resolveMaterialTotalCost(r.total_cost, r.quantity, r.unit_price), 0) +
    pendingCreateSum
  );
}

/**
 * Fetch authoritative site stock summary via server RPC when online,
 * or compute from provided materials/movements when offline.
 */
export async function getSiteStockSummaryServer(siteId: string): Promise<MaterialStockSummary[] | null> {
  if (!networkStatus.getNetworkState().isConnected) return null;
  try {
    const { data, error } = await (supabase.rpc as any)('get_site_stock_summary', { p_site_id: siteId });
    if (error || !Array.isArray(data)) return null;
    return data.map((row: any) => ({
      key: `${row.site_id}::${String(row.material_name || '').trim().toLowerCase()}::${String(row.unit || '').trim().toLowerCase()}`,
      siteId: row.site_id,
      siteName: '',
      name: row.material_name,
      category: '',
      unit: row.unit,
      totalPurchased: Number(row.total_purchased || 0),
      totalUsed: Number(row.total_used || 0),
      availableQuantity: Number(row.available_quantity || 0),
      totalPurchaseCost: Number(row.total_purchase_cost || 0),
      latestUnitPrice: 0,
      lastUpdated: '',
    }));
  } catch {
    return null;
  }
}

export async function recordMaterialMovement(params: {
  site_id: string;
  material_name: string;
  unit: string;
  movement_type: 'USAGE' | 'RETURN' | 'ADJUSTMENT';
  quantity: number;
  movement_date?: string;
  remarks?: string;
  idempotency_key?: string;
}): Promise<void> {
  if (params.movement_type === 'ADJUSTMENT') {
    if (!Number.isFinite(params.quantity) || params.quantity === 0) {
      throw new Error('Adjustment quantity must be a valid non-zero number.');
    }
  } else if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    throw new Error('Movement quantity must be a valid number greater than 0.');
  }
  const currentUserId = await resolveUserId();
  if (!currentUserId) {
    throw new Error('You must be signed in to record a stock movement.');
  }

  const trimmedName = params.material_name.trim();
  const trimmedUnit = params.unit.trim();
  const movementDate = params.movement_date || getTodayLocalDateStr();
  const remarks = params.remarks?.trim() || null;
  const idempotencyKey = params.idempotency_key?.trim() || generateUUID();

  const queueOfflineMovement = async () => {
    if (params.movement_type === 'USAGE' || (params.movement_type === 'ADJUSTMENT' && params.quantity < 0)) {
      const [matsRes, mvsRes] = await Promise.all([
        getMaterialsWithCache(params.site_id, currentUserId, false),
        getMaterialMovements(params.site_id, currentUserId, false, false),
      ]);
      if (!matsRes || !Array.isArray(matsRes.data) || !Array.isArray(mvsRes)) {
        throw new Error('Unable to verify available stock offline.');
      }
      const summary = computeSiteStockSummary(matsRes.data, mvsRes);
      const key = `${params.site_id}::${trimmedName.toLowerCase()}::${trimmedUnit.toLowerCase()}`;
      const item = summary.find((s) => s.key === key);
      const available = item ? item.availableQuantity : 0;
      const delta = params.movement_type === 'USAGE' ? -params.quantity : params.quantity;
      if (available + delta < 0) {
        throw new Error(`Insufficient stock: requested ${Math.abs(delta)} ${trimmedUnit}, available ${available} ${trimmedUnit}.`);
      }
    }

    bumpMutationEpoch(currentUserId, 'materials');
    const movementPayload = {
      site_id: params.site_id,
      material_name: trimmedName,
      unit: trimmedUnit,
      movement_type: params.movement_type,
      quantity: params.quantity,
      movement_date: movementDate,
      remarks,
      idempotency_key: idempotencyKey,
    };

    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'material_movements',
      entity_id: idempotencyKey,
      operation_type: 'create',
      payload: movementPayload,
      parent_id: params.site_id,
      idempotency_key: idempotencyKey,
    });

    const optimisticMovement: MaterialMovementRow = {
      id: idempotencyKey,
      owner_id: currentUserId,
      site_id: params.site_id,
      material_name: trimmedName,
      unit: trimmedUnit,
      movement_type: params.movement_type,
      quantity: params.quantity,
      movement_date: movementDate,
      remarks,
      created_at: new Date().toISOString(),
    } as MaterialMovementRow;

    for (const cacheKey of [`material_movements_${params.site_id}`, 'material_movements_all']) {
      const cached = await offlineStorage.get<MaterialMovementRow[]>(currentUserId, cacheKey);
      const list = Array.isArray(cached?.data) ? cached.data : [];
      if (!list.some((m) => m.id === optimisticMovement.id)) {
        await offlineStorage.set(currentUserId, cacheKey, [optimisticMovement, ...list]);
      }
    }

    invalidateRequestCache('materials_', currentUserId);
    invalidateRequestCache('material_movements_', currentUserId);
    invalidateRequestCache('dashboard_', currentUserId);
    dataSync.notify({ entity: 'materials', action: 'invalidate' });
  };

  if (!networkStatus.getNetworkState().isConnected) {
    await queueOfflineMovement();
    return;
  }

  // Prefer atomic PostgreSQL RPC when migration 018 is deployed
  const rpcClient = supabase as unknown as {
    rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ error: { code?: string; message?: string } | null }>;
  };
  if (typeof rpcClient.rpc === 'function') {
    try {
      const { error: rpcError } = await rpcClient.rpc('record_material_movement_atomic', {
        p_site_id: params.site_id,
        p_material_name: trimmedName,
        p_unit: trimmedUnit,
        p_movement_type: params.movement_type,
        p_quantity: params.quantity,
        p_movement_date: movementDate,
        p_remarks: remarks,
        p_idempotency_key: idempotencyKey,
      });

      if (!rpcError) {
        bumpMutationEpoch(currentUserId, 'materials');
        invalidateRequestCache('materials_', currentUserId);
        invalidateRequestCache('material_movements_', currentUserId);
        dataSync.notify({ entity: 'materials', action: 'invalidate' });
        return;
      }

      const errCode = String(rpcError.code || '');
      const errMsg = String(rpcError.message || '');
      const isNetwork =
        errMsg.includes('Network request failed') ||
        errMsg.includes('Failed to fetch') ||
        errMsg.includes('timeout');
      if (isNetwork) {
        await queueOfflineMovement();
        return;
      }

      const isMissingRpc =
        errCode === '42883' ||
        errCode === 'PGRST202' ||
        (errMsg.includes('Could not find the function') && errMsg.includes('record_material_movement_atomic')) ||
        (errMsg.includes('does not exist') && errMsg.includes('record_material_movement_atomic'));

      if (isMissingRpc) {
        throw new Error('Required database RPC record_material_movement_atomic is unavailable. Failing closed to protect stock integrity.');
      }
      throw new Error(formatDatabaseError(rpcError, 'Failed to record stock movement.'));
    } catch (err: any) {
      const errMsg = String(err?.message || '');
      if (
        errMsg.includes('Network request failed') ||
        errMsg.includes('Failed to fetch') ||
        errMsg.includes('timeout')
      ) {
        await queueOfflineMovement();
        return;
      }
      throw err;
    }
  }

  // Fail closed when atomic stock RPC is unavailable (no unsafe non-atomic fallback)
  throw new Error('Required database RPC record_material_movement_atomic is unavailable. Failing closed to protect stock integrity.');
}

export function computeSiteStockSummary(
  materials: MaterialItem[],
  movements: MaterialMovementRow[]
): MaterialStockSummary[] {
  const map = new Map<string, MaterialStockSummary>();

  materials.forEach((m) => {
    const k = `${m.siteId}::${m.name.trim().toLowerCase()}::${m.unit.trim().toLowerCase()}`;
    const existing = map.get(k);
    const rawQty = Number(m.quantity);
    const rawReceived = Number(m.received);
    const purchased = Number.isFinite(rawQty)
      ? rawQty
      : (Number.isFinite(rawReceived) ? rawReceived : 0);
    const rawUsed = Number(m.used);
    const legacyUsed = Number.isFinite(rawUsed) ? rawUsed : 0;

    if (!existing) {
      const available = Number((purchased - legacyUsed).toFixed(4));
      map.set(k, {
        key: k,
        siteId: m.siteId,
        siteName: m.siteName,
        name: m.name.trim(),
        category: m.category,
        unit: m.unit,
        totalPurchased: purchased,
        totalUsed: legacyUsed,
        availableQuantity: available,
        isNegativeDeficit: available < 0,
        deficitQuantity: available < 0 ? Math.abs(available) : 0,
        latestUnitPrice: m.unitPrice,
        totalPurchaseCost: m.totalCost,
      });
    } else {
      existing.totalPurchased += purchased;
      existing.totalUsed += legacyUsed;
      existing.totalPurchaseCost += m.totalCost;
      if (m.unitPrice > 0 && existing.latestUnitPrice === 0) {
        existing.latestUnitPrice = m.unitPrice;
      }
      const available = Number((existing.totalPurchased - existing.totalUsed).toFixed(4));
      existing.availableQuantity = available;
      existing.isNegativeDeficit = available < 0;
      existing.deficitQuantity = available < 0 ? Math.abs(available) : 0;
    }
  });

  movements.forEach((mv) => {
    const k = `${mv.site_id}::${mv.material_name.trim().toLowerCase()}::${mv.unit.trim().toLowerCase()}`;
    let existing = map.get(k);
    if (!existing) {
      existing = {
        key: k,
        siteId: mv.site_id,
        siteName: '',
        name: mv.material_name.trim(),
        category: 'Other',
        unit: mv.unit.trim(),
        totalPurchased: 0,
        totalUsed: 0,
        availableQuantity: 0,
        isNegativeDeficit: false,
        deficitQuantity: 0,
        latestUnitPrice: 0,
        totalPurchaseCost: 0,
      };
      map.set(k, existing);
    }
    const rawMvQty = Number(mv.quantity);
    const qty = Number.isFinite(rawMvQty) ? rawMvQty : 0;
    if (mv.movement_type === 'USAGE') {
      existing.totalUsed += qty;
    } else if (mv.movement_type === 'RETURN' || mv.movement_type === 'ADJUSTMENT') {
      existing.totalPurchased += qty;
    }
    const available = Number((existing.totalPurchased - existing.totalUsed).toFixed(4));
    existing.availableQuantity = available;
    existing.isNegativeDeficit = available < 0;
    existing.deficitQuantity = available < 0 ? Math.abs(available) : 0;
  });

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}


