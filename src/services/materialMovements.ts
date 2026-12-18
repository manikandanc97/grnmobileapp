import { supabase } from '@/lib/supabase';
import { MaterialMovementRow } from '@/types/database';
import type { MaterialItem } from '@/types/dashboard';
import { formatDatabaseError } from '@/lib/errorHandler';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, fetchAllSupabasePages, getWithShortTtl, invalidateRequestCache } from '@/lib/requestCache';
import { getTodayLocalDateStr } from '@/lib/dateUtils';
import { offlineStorage } from './offlineStorage';
import { offlineQueue, generateUUID } from './offlineQueue';
import { networkStatus } from './networkStatus';
import {
  MATERIAL_MOVEMENT_COLUMNS,
  buildIlikeOr,
  getMaterialsWithCache,
  resolveUserId,
} from './materialQueries';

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



