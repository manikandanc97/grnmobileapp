import { supabase } from '@/lib/supabase';
import { dataSync } from '@/lib/dataSync';
import type { QueuedOperation } from './offlineQueue';
import {
  transformMaterialRow,
  upsertMaterialInOfflineCaches,
  removeMaterialFromOfflineCaches,
} from './materialQueries';
import { getRequestCacheSafe, reconcileSiteCache } from './offlineSyncReconcile';
import {
  executeExpenseSync,
  executeNotificationSync,
  executeSalarySettingSync,
  executeSiteCashSync,
  executeSiteLaborSync,
  executeWeeklySettlementSync,
} from './offlineSyncFinanceExecutors';

export function getSiteImagesSafe(): typeof import('./siteImages') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('./siteImages') ?? null;
  } catch {
    return null;
  }
}

async function executeSiteSync(op: QueuedOperation, userId: string): Promise<void> {
  const { operation_type, entity_id, payload } = op;
  if (operation_type === 'create') {
    const insertPayload = {
      id: entity_id,
      owner_id: userId,
      ...payload,
    };
    const { data, error } = await supabase
      .from('sites')
      .upsert(insertPayload, { onConflict: 'id' })
      .select()
      .single();
    if (error) throw error;
    await reconcileSiteCache(userId, 'upsert', data);
    dataSync.notify({ entity: 'sites', action: 'create', payload: data });
  } else if (operation_type === 'update') {
    const { data, error } = await supabase
      .from('sites')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', entity_id)
      .eq('owner_id', userId)
      .select()
      .single();
    if (error) throw error;
    await reconcileSiteCache(userId, 'upsert', data);
    dataSync.notify({ entity: 'sites', action: 'update', payload: data });
  } else if (operation_type === 'delete') {
    const { error } = await supabase
      .from('sites')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', entity_id)
      .eq('owner_id', userId);
    if (error) throw error;
    await reconcileSiteCache(userId, 'delete', entity_id);
    dataSync.notify({ entity: 'sites', action: 'delete', payload: { id: entity_id } });
  }
}

async function executeMaterialSync(op: QueuedOperation, userId: string): Promise<void> {
  const { operation_type, entity_id, payload } = op;
  if (operation_type === 'create') {
    const insertPayload = {
      id: entity_id,
      owner_id: userId,
      ...payload,
    };
    const { data, error } = await supabase
      .from('materials')
      .upsert(insertPayload, { onConflict: 'id' })
      .select('*, sites(name)')
      .single();
    if (error) throw error;
    await upsertMaterialInOfflineCaches?.(userId, data);
    const created = transformMaterialRow(data);
    dataSync.notify({ entity: 'materials', action: 'create', payload: created });
  } else if (operation_type === 'update') {
    const { data, error } = await supabase
      .from('materials')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', entity_id)
      .eq('owner_id', userId)
      .select('*, sites(name)')
      .single();
    if (error) throw error;
    await upsertMaterialInOfflineCaches?.(userId, data);
    const updated = transformMaterialRow(data);
    dataSync.notify({ entity: 'materials', action: 'update', payload: updated });
  } else if (operation_type === 'delete') {
    const { error } = await supabase
      .from('materials')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', entity_id)
      .eq('owner_id', userId);
    if (error) throw error;
    await removeMaterialFromOfflineCaches?.(userId, entity_id, op.parent_id);
    dataSync.notify({ entity: 'materials', action: 'delete', payload: { id: entity_id } });
  }
}

async function executeMaterialMovementSync(op: QueuedOperation, userId: string): Promise<void> {
  const rpcClient = supabase as unknown as {
    rpc?: (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ error: { code?: string; message?: string } | null }>;
  };
  if (typeof rpcClient.rpc !== 'function') {
    throw new Error(
      'Required database RPC record_material_movement_atomic is unavailable. Failing closed.',
    );
  }

  const movementPayload = op.payload as {
    site_id: string;
    material_name: string;
    unit: string;
    movement_type: 'USAGE' | 'RETURN' | 'ADJUSTMENT';
    quantity: number;
    movement_date?: string;
    remarks?: string | null;
  };

  const { error: rpcError } = await rpcClient.rpc('record_material_movement_atomic', {
    p_site_id: movementPayload.site_id,
    p_material_name: movementPayload.material_name,
    p_unit: movementPayload.unit,
    p_movement_type: movementPayload.movement_type,
    p_quantity: movementPayload.quantity,
    p_movement_date: movementPayload.movement_date,
    p_remarks: movementPayload.remarks ?? null,
    p_idempotency_key: op.idempotency_key,
  });

  if (rpcError) {
    const errCode = String(rpcError.code || '');
    const errMsg = String(rpcError.message || '');
    const isMissingRpc =
      errCode === '42883' ||
      errCode === 'PGRST202' ||
      (errMsg.includes('Could not find the function') &&
        errMsg.includes('record_material_movement_atomic')) ||
      (errMsg.includes('does not exist') && errMsg.includes('record_material_movement_atomic'));
    if (isMissingRpc) {
      throw new Error(
        'Required database RPC record_material_movement_atomic is unavailable. Failing closed.',
      );
    }
    throw rpcError;
  }

  const cache = getRequestCacheSafe();
  cache?.bumpMutationEpoch?.(userId, 'materials');
  cache?.invalidateRequestCache?.('materials_', userId);
  cache?.invalidateRequestCache?.('material_movements_', userId);
  cache?.invalidateRequestCache?.('dashboard_', userId);
  dataSync.notify({ entity: 'materials', action: 'invalidate' });
}

export async function executeQueuedOperation(op: QueuedOperation, userId: string): Promise<void> {
  if (op.owner_id !== userId) {
    throw new Error(
      'Cross-account offline sync blocked: operation owner does not match active session.',
    );
  }

  switch (op.entity_type) {
    case 'sites':
      await executeSiteSync(op, userId);
      return;
    case 'materials':
      await executeMaterialSync(op, userId);
      return;
    case 'material_movements':
      await executeMaterialMovementSync(op, userId);
      return;
    case 'expenses':
      await executeExpenseSync(op, userId);
      return;
    case 'site_labor':
      await executeSiteLaborSync(op, userId);
      return;
    case 'site_salary_settings':
      await executeSalarySettingSync(op, userId);
      return;
    case 'weekly_labour_settlements':
      await executeWeeklySettlementSync(op);
      return;
    case 'site_cash':
      await executeSiteCashSync(op, userId);
      return;
    case 'notifications':
      await executeNotificationSync(op, userId);
      return;
    default:
      throw new Error(`Unsupported entity type: ${op.entity_type}`);
  }
}
