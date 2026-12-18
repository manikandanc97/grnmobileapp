import { supabase } from '@/lib/supabase';
import { formatDatabaseError } from '@/lib/errorHandler';
import { MaterialCategory, MaterialItem } from '@/types/dashboard';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, invalidateRequestCache } from '@/lib/requestCache';
import { calculateMaterialCost } from '@/lib/finance';
import { createNotification } from './notifications';
import { generateUUID } from '@/lib/uuid';
import { normalizeMaterialCategory } from '@/lib/materialStockCalculations';
import { offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';
import {
  type CreateMaterialParams,
  type MaterialInsert,
  type MaterialUpdate,
  removeMaterialFromOfflineCaches,
  resolveUserId,
  transformMaterialRow,
  upsertMaterialInOfflineCaches,
} from './materialQueries';
import {
  findExistingMaterialRaw,
  validateMaterialUpdateAgainstStock,
} from './materialValidation';

export { normalizeMaterialCategory };
export * from './materialQueries';
export * from './materialMovements';

function isNetworkError(err: any): boolean {
  return Boolean(
    err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout'),
  );
}

export async function createMaterial(
  params: CreateMaterialParams,
  userId?: string,
): Promise<MaterialItem> {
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

  const enqueueOptimisticCreate = async (): Promise<MaterialItem> => {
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
  };

  const isConnected = networkStatus.getNetworkState().isConnected;
  if (!isConnected && currentUserId) {
    return enqueueOptimisticCreate();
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
    if (isNetworkError(err) && currentUserId) {
      return enqueueOptimisticCreate();
    }
    throw new Error(formatDatabaseError(err, 'Failed to create new material.'));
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
  const existingRaw = currentUserId ? await findExistingMaterialRaw(id, currentUserId) : null;
  const siteId = existingRaw?.site_id;
  const isConnected = networkStatus.getNetworkState().isConnected;

  const enqueueAndCleanupOfflineDelete = async () => {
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
  };

  if (!isConnected && currentUserId) {
    await enqueueAndCleanupOfflineDelete();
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
    if (isNetworkError(err) && currentUserId) {
      await enqueueAndCleanupOfflineDelete();
      return;
    }

    throw new Error(formatDatabaseError(err, 'Failed to delete material.'));
  }
}
