import { supabase } from '@/lib/supabase';
import {
  assertMaterialStockUpdateValid,
  doesMaterialUpdateRequireStockCheck,
} from '@/lib/materialStockCalculations';
import { offlineStorage } from './offlineStorage';
import { networkStatus } from './networkStatus';
import {
  type CreateMaterialParams,
  getMaterialsWithCache,
  transformMaterialRow,
} from './materialQueries';
import { getMaterialMovements } from './materialMovements';

export async function findExistingMaterialRaw(
  id: string,
  userId: string,
  siteId?: string,
): Promise<any | null> {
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

export async function validateMaterialUpdateAgainstStock(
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

  if (
    !doesMaterialUpdateRequireStockCheck(
      existing,
      nextSiteId,
      nextName,
      nextUnit,
      nextQty,
      nextUsed,
      nextReceived,
    )
  ) {
    return;
  }

  const [matsRes, mvsRes] = await Promise.all([
    getMaterialsWithCache(existing.siteId, userId, true),
    getMaterialMovements(existing.siteId, userId, true, true),
  ]);
  if (!matsRes || !Array.isArray(matsRes.data) || !Array.isArray(mvsRes)) {
    throw new Error(
      'Unable to verify current stock levels. Please check your connection and try again.',
    );
  }

  assertMaterialStockUpdateValid({
    id,
    existing,
    nextSiteId,
    nextName,
    nextUnit,
    nextQty,
    nextUsed,
    siteMaterials: matsRes.data,
    siteMovements: mvsRes,
  });
}
