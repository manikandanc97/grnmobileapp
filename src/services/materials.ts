import { supabase } from '@/lib/supabase';
import { Database, MaterialRow, MaterialMovementRow, SiteRow } from '@/types/database';
import { formatDatabaseError } from './sites';
import { MaterialItem, MaterialCategory, MaterialUnit, MaterialStatus } from '@/types/dashboard';
import { dataSync } from '@/lib/dataSync';
import { getWithShortTtl } from '@/lib/requestCache';
import { createNotification } from './notifications';
import { offlineStorage } from './offlineStorage';
import { offlineQueue, generateUUID } from './offlineQueue';
import { networkStatus } from './networkStatus';

export type MaterialInsert = Database['public']['Tables']['materials']['Insert'];
export type MaterialUpdate = Database['public']['Tables']['materials']['Update'];

export interface CreateMaterialParams {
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

  const qty = Number(row.quantity) || 0;
  const unitPrice = Number(row.unit_price) || 0;
  const totalCost = Number(row.total_cost) || (qty * unitPrice);

  return {
    id: row.id,
    name: row.name,
    category: row.category as MaterialCategory,
    siteId: row.site_id,
    siteName: siteName || 'Unknown Site',
    quantity: qty,
    unit: row.unit as MaterialUnit,
    status: row.status as MaterialStatus,
    used: Number(row.used) || 0,
    received: Number(row.received) || 0,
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
  if (userId) return userId;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id || '';
  } catch {
    return '';
  }
}

export interface MaterialsFetchResult {
  data: MaterialItem[];
  isCached: boolean;
  cachedAt: string | null;
}

async function filterCachedMaterialsByActiveSites(
  userId: string,
  items: any[],
): Promise<any[]> {
  try {
    const sitesCached = await offlineStorage.get<SiteRow[]>(userId, 'sites_list');
    if (!sitesCached || !Array.isArray(sitesCached.data)) {
      return items;
    }
    const activeSiteIds = new Set(
      sitesCached.data.filter((s) => !s.deleted_at).map((s) => s.id),
    );
    return items.filter((m) => activeSiteIds.has(m.site_id));
  } catch {
    return items;
  }
}

export async function getMaterialsWithCache(
  siteId?: string,
  userId?: string,
  forceRefresh = false,
): Promise<MaterialsFetchResult> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `materials_${siteId || 'all'}`;
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    return getWithShortTtl(
      currentUserId,
      cacheKey,
      10_000,
      async () => {
        try {
          let query = supabase
            .from('materials')
            .select('*, sites!inner(name, deleted_at)')
            .is('deleted_at', null)
            .is('sites.deleted_at', null)
            .order('created_at', { ascending: false });

          if (siteId) {
            query = query.eq('site_id', siteId);
          }

          const { data, error } = await query;
          if (error || !data) throw error || new Error('Failed to fetch materials.');

          const rawItems = (data || []) as any[];
          if (currentUserId) {
            await offlineStorage.set(currentUserId, cacheKey, rawItems);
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

export async function createMaterial(params: CreateMaterialParams, userId?: string): Promise<MaterialItem> {
  const currentUserId = await resolveUserId(userId);
  const materialId = generateUUID();

  const insertPayload: MaterialInsert = {
    id: materialId,
    site_id: params.site_id,
    name: params.name.trim(),
    category: params.category,
    quantity: params.quantity,
    unit: params.unit,
    status: params.status,
    used: params.used || 0,
    received: params.received || params.quantity,
    unit_price: params.unit_price || 0,
    total_cost: params.total_cost || 0,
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

    const cacheKey = `materials_${params.site_id}`;
    const cached = await offlineStorage.get<any[]>(currentUserId, cacheKey);
    const list = cached?.data || [];
    await offlineStorage.set(currentUserId, cacheKey, [optimisticRow, ...list]);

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
      await offlineStorage.set(currentUserId, `material_${data.id}`, data);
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

      const cacheKey = `materials_${params.site_id}`;
      const cached = await offlineStorage.get<any[]>(currentUserId, cacheKey);
      const list = cached?.data || [];
      await offlineStorage.set(currentUserId, cacheKey, [optimisticRow, ...list]);

      dataSync.notify({ entity: 'materials', action: 'create', payload: transformed });
      return transformed;
    }

    throw new Error(formatDatabaseError(err, 'Failed to create new material.'));
  }
}

export async function updateMaterial(
  id: string,
  params: Partial<CreateMaterialParams>,
  userId?: string,
): Promise<MaterialItem> {
  const currentUserId = await resolveUserId(userId);
  const updatePayload: MaterialUpdate = {
    ...(params.site_id ? { site_id: params.site_id } : {}),
    ...(params.name ? { name: params.name.trim() } : {}),
    ...(params.category ? { category: params.category } : {}),
    ...(params.quantity !== undefined ? { quantity: params.quantity } : {}),
    ...(params.unit ? { unit: params.unit } : {}),
    ...(params.status ? { status: params.status } : {}),
    ...(params.used !== undefined ? { used: params.used } : {}),
    ...(params.received !== undefined ? { received: params.received } : {}),
    ...(params.unit_price !== undefined ? { unit_price: params.unit_price } : {}),
    ...(params.total_cost !== undefined ? { total_cost: params.total_cost } : {}),
    ...(params.supplier !== undefined ? { supplier: params.supplier.trim() || null } : {}),
    ...(params.remarks !== undefined ? { remarks: params.remarks.trim() || null } : {}),
    ...(params.purchase_date !== undefined ? { purchase_date: params.purchase_date } : {}),
    updated_at: new Date().toISOString(),
    last_updated: new Date().toISOString(),
  };

  const isConnected = networkStatus.getNetworkState().isConnected;

  if (!isConnected && currentUserId) {
    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'materials',
      entity_id: id,
      operation_type: 'update',
      payload: updatePayload,
      parent_id: params.site_id,
    });

    const cached = await offlineStorage.get<any>(currentUserId, `material_${id}`);
    const updatedRaw = { ...(cached?.data || {}), ...updatePayload, id };
    await offlineStorage.set(currentUserId, `material_${id}`, updatedRaw);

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
    await offlineStorage.set(currentUserId, `material_${id}`, data);
  }

  dataSync.notify({ entity: 'materials', action: 'update', payload: updated });
  return updated;
}

export async function softDeleteMaterial(id: string): Promise<void> {
  const { error } = await supabase
    .from('materials')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id);

  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to delete material.'));
  }

  const currentUserId = await resolveUserId();
  if (currentUserId) {
    await offlineStorage.remove(currentUserId, `material_${id}`);
  }

  dataSync.notify({ entity: 'materials', action: 'delete', payload: { id } });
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
  latestUnitPrice: number;
  totalPurchaseCost: number;
}

export async function getMaterialMovements(
  siteId?: string,
  userId?: string,
  forceRefresh = false,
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
        let query = supabase
          .from('material_movements')
          .select('*')
          .order('movement_date', { ascending: false });
        if (siteId) query = query.eq('site_id', siteId);
        const { data, error } = await query;
        if (error) {
          // Gracefully return empty if migration 014 not yet applied
          if (String(error.code || '') === '42P01' || String(error.message || '').includes('does not exist')) {
            return [];
          }
          throw error;
        }
        const rows = data || [];
        if (currentUserId) {
          await offlineStorage.set(currentUserId, cacheKey, rows);
        }
        return rows;
      } catch {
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

export async function recordMaterialMovement(params: {
  site_id: string;
  material_name: string;
  unit: string;
  movement_type: 'USAGE' | 'RETURN' | 'ADJUSTMENT';
  quantity: number;
  movement_date?: string;
  remarks?: string;
}): Promise<void> {
  const currentUserId = await resolveUserId();
  const payload = {
    owner_id: currentUserId,
    site_id: params.site_id,
    material_name: params.material_name.trim(),
    unit: params.unit.trim(),
    movement_type: params.movement_type,
    quantity: params.quantity,
    movement_date: params.movement_date || new Date().toISOString().split('T')[0],
    remarks: params.remarks?.trim() || null,
  };

  const { error } = await supabase.from('material_movements').insert(payload);
  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to record stock movement.'));
  }
  dataSync.notify({ entity: 'materials', action: 'invalidate' });
}

export function computeSiteStockSummary(
  materials: MaterialItem[],
  movements: MaterialMovementRow[]
): MaterialStockSummary[] {
  const map = new Map<string, MaterialStockSummary>();

  materials.forEach((m) => {
    const k = `${m.siteId}::${m.name.trim().toLowerCase()}::${m.unit.trim().toLowerCase()}`;
    const existing = map.get(k);
    const purchased = Number(m.received || m.quantity || 0);
    const legacyUsed = Number(m.used || 0);

    if (!existing) {
      map.set(k, {
        key: k,
        siteId: m.siteId,
        siteName: m.siteName,
        name: m.name.trim(),
        category: m.category,
        unit: m.unit,
        totalPurchased: purchased,
        totalUsed: legacyUsed,
        availableQuantity: Math.max(0, purchased - legacyUsed),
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
      existing.availableQuantity = Math.max(0, existing.totalPurchased - existing.totalUsed);
    }
  });

  movements.forEach((mv) => {
    const k = `${mv.site_id}::${mv.material_name.trim().toLowerCase()}::${mv.unit.trim().toLowerCase()}`;
    const existing = map.get(k);
    if (!existing) return;
    const qty = Number(mv.quantity || 0);
    if (mv.movement_type === 'USAGE') {
      existing.totalUsed += qty;
    } else if (mv.movement_type === 'RETURN' || mv.movement_type === 'ADJUSTMENT') {
      existing.totalPurchased += qty;
    }
    existing.availableQuantity = Math.max(0, existing.totalPurchased - existing.totalUsed);
  });

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}


