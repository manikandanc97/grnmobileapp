import { supabase } from '@/lib/supabase';
import { MaterialMovementRow } from '@/types/database';
import { formatDatabaseError } from '@/lib/errorHandler';
import { MaterialCategory, MaterialItem } from '@/types/dashboard';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, invalidateRequestCache } from '@/lib/requestCache';
import { calculateMaterialCost } from '@/lib/finance';
import { createNotification } from './notifications';
import { offlineStorage } from './offlineStorage';
import { offlineQueue, generateUUID } from './offlineQueue';
import { networkStatus } from './networkStatus';
import {
  type CreateMaterialParams,
  type MaterialInsert,
  type MaterialUpdate,
  getMaterialsWithCache,
  removeMaterialFromOfflineCaches,
  resolveUserId,
  transformMaterialRow,
  upsertMaterialInOfflineCaches,
} from './materialQueries';
import { getMaterialMovements } from './materialMovements';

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

export * from './materialQueries';
export * from './materialMovements';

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

