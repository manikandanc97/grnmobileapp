import { supabase } from '@/lib/supabase';
import { dataSync } from '@/lib/dataSync';
import { normalizeExpenseCategory, toLegacyExpenseCategory } from '@/lib/constants/expenses';
import type { QueuedOperation } from './offlineQueue';
import {
  transformMaterialRow,
  upsertMaterialInOfflineCaches,
  removeMaterialFromOfflineCaches,
} from './materialQueries';
import {
  getRequestCacheSafe,
  reconcileCashCache,
  reconcileExpenseCache,
  reconcileSiteCache,
} from './offlineSyncReconcile';

export function getSiteImagesSafe(): typeof import('./siteImages') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('./siteImages') ?? null;
  } catch {
    return null;
  }
}

export async function executeQueuedOperation(op: QueuedOperation, userId: string): Promise<void> {
  if (op.owner_id !== userId) {
    throw new Error('Cross-account offline sync blocked: operation owner does not match active session.');
  }
  const { entity_type, operation_type, entity_id, payload } = op;

  switch (entity_type) {
    case 'sites': {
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
      break;
    }

    case 'materials': {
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
      break;
    }

    case 'material_movements': {
      const rpcClient = supabase as unknown as {
        rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ error: { code?: string; message?: string } | null }>;
      };
      if (typeof rpcClient.rpc !== 'function') {
        throw new Error('Required database RPC record_material_movement_atomic is unavailable. Failing closed.');
      }

      const movementPayload = payload as {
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
          (errMsg.includes('Could not find the function') && errMsg.includes('record_material_movement_atomic')) ||
          (errMsg.includes('does not exist') && errMsg.includes('record_material_movement_atomic'));
        if (isMissingRpc) {
          throw new Error('Required database RPC record_material_movement_atomic is unavailable. Failing closed.');
        }
        throw rpcError;
      }

      const cache = getRequestCacheSafe();
      cache?.bumpMutationEpoch?.(userId, 'materials');
      cache?.invalidateRequestCache?.('materials_', userId);
      cache?.invalidateRequestCache?.('material_movements_', userId);
      cache?.invalidateRequestCache?.('dashboard_', userId);
      dataSync.notify({ entity: 'materials', action: 'invalidate' });
      break;
    }

    case 'expenses': {
      if (operation_type === 'create') {
        let insertPayload = {
          id: entity_id,
          owner_id: userId,
          ...payload,
          category: (payload as any)?.category === null ? null : normalizeExpenseCategory((payload as any)?.category),
        };
        let { data, error } = await supabase
          .from('expenses')
          .upsert(insertPayload, { onConflict: 'id' })
          .select('*, sites(name)')
          .single();

        if (error && (error.code === '23514' || error.message?.includes('expenses_category_check'))) {
          insertPayload = {
            ...insertPayload,
            category: toLegacyExpenseCategory(insertPayload.category),
          };
          const retryRes = await supabase
            .from('expenses')
            .upsert(insertPayload, { onConflict: 'id' })
            .select('*, sites(name)')
            .single();
          data = retryRes.data;
          error = retryRes.error;
        }

        if (error) throw error;
        await reconcileExpenseCache(userId, 'upsert', data);
        dataSync.notify({ entity: 'expenses', action: 'create', payload: data as any });
      } else if (operation_type === 'update') {
        let updatePayload = {
          ...payload,
          ...((payload as any)?.category === null
            ? { category: null }
            : (payload as any)?.category
              ? { category: normalizeExpenseCategory((payload as any).category) }
              : {}),
          updated_at: new Date().toISOString(),
        };
        let { data, error } = await supabase
          .from('expenses')
          .update(updatePayload)
          .eq('id', entity_id)
          .eq('owner_id', userId)
          .select('*, sites(name)')
          .single();

        if (error && (error.code === '23514' || error.message?.includes('expenses_category_check')) && (payload as any)?.category) {
          updatePayload = {
            ...updatePayload,
            category: toLegacyExpenseCategory((payload as any).category),
          };
          const retryRes = await supabase
            .from('expenses')
            .update(updatePayload)
            .eq('id', entity_id)
            .eq('owner_id', userId)
            .select('*, sites(name)')
            .single();
          data = retryRes.data;
          error = retryRes.error;
        }

        if (error) throw error;
        await reconcileExpenseCache(userId, 'upsert', data);
        dataSync.notify({ entity: 'expenses', action: 'update', payload: data as any });
      } else if (operation_type === 'delete') {
        const { error } = await supabase
          .from('expenses')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', entity_id)
          .eq('owner_id', userId);
        if (error) throw error;
        await reconcileExpenseCache(userId, 'delete', entity_id, op.parent_id);
        dataSync.notify({ entity: 'expenses', action: 'delete', payload: { id: entity_id } });
      }
      break;
    }

    case 'site_labor': {
      if (operation_type === 'delete') {
        const { error } = await supabase
          .from('site_labor_daily')
          .delete()
          .eq('id', entity_id)
          .eq('owner_id', userId);
        if (error) throw error;
        dataSync.notify({ entity: 'site_labor', action: 'delete', payload: { id: entity_id, ...payload } });
        break;
      }
      // Upsert by site_id + work_date
      const insertPayload = {
        owner_id: userId,
        ...payload,
      };
      const { data, error } = await supabase
        .from('site_labor_daily')
        .upsert(insertPayload, { onConflict: 'site_id,work_date' })
        .select()
        .single();
      if (error) throw error;
      dataSync.notify({ entity: 'site_labor', action: 'update', payload: data });
      break;
    }

    case 'site_salary_settings': {
      const upsertPayload = {
        ...payload,
        site_id: payload?.site_id || entity_id,
        owner_id: userId,
      };
      const { error } = await supabase
        .from('site_salary_settings')
        .upsert(upsertPayload, { onConflict: 'site_id' });
      if (error) throw error;
      break;
    }

    case 'weekly_labour_settlements': {
      const { data, error } = await supabase.rpc('record_weekly_labour_settlement', payload);
      if (error) throw error;
      if (data?.expense_id) {
        const { data: expRow } = await supabase
          .from('expenses')
          .select('*, sites(name)')
          .eq('id', data.expense_id)
          .maybeSingle();
        if (expRow) {
          dataSync.notify({ entity: 'expenses', action: 'create', payload: expRow as any });
        }
      }
      dataSync.notify({ entity: 'site_labor', action: 'update', payload: data });
      break;
    }

    case 'site_cash': {
      if (operation_type === 'create') {
        const insertPayload = {
          id: entity_id,
          ...payload,
          owner_id: userId,
        };
        let { data, error } = await supabase
          .from('site_cash_transactions')
          .insert(insertPayload)
          .select()
          .single();

        if (error?.code === '23505') {
          const { data: existing, error: fetchError } = await supabase
            .from('site_cash_transactions')
            .select('*')
            .eq('id', entity_id)
            .eq('owner_id', userId)
            .maybeSingle();
          if (fetchError) throw fetchError;
          if (!existing || existing.owner_id !== userId) {
            throw new Error('Cash transaction duplicate conflict: ownership verification failed.');
          }
          data = existing;
          error = null;
        }

        if (error) throw error;
        await reconcileCashCache(userId, 'upsert', data);
        dataSync.notify({ entity: 'site_cash', action: 'create', payload: data });
      } else if (operation_type === 'update') {
        const { data, error } = await supabase
          .from('site_cash_transactions')
          .update({ ...payload, updated_at: new Date().toISOString() })
          .eq('id', entity_id)
          .eq('owner_id', userId)
          .select()
          .single();
        if (error) throw error;
        await reconcileCashCache(userId, 'upsert', data);
        dataSync.notify({ entity: 'site_cash', action: 'update', payload: data });
      } else if (operation_type === 'delete') {
        const { error } = await supabase
          .from('site_cash_transactions')
          .delete()
          .eq('id', entity_id)
          .eq('owner_id', userId);
        if (error) throw error;
        await reconcileCashCache(userId, 'delete', entity_id, op.parent_id);
        dataSync.notify({ entity: 'site_cash', action: 'delete', payload: { id: entity_id } });
      }
      break;
    }

    case 'notifications': {
      if (operation_type === 'create') {
        const insertPayload = {
          id: entity_id,
          ...payload,
          user_id: userId,
        };
        (dataSync as any).markLocalNotification?.(entity_id);
        let { data, error } = await supabase
          .from('notifications')
          .insert(insertPayload)
          .select()
          .single();

        if (error?.code === '23505') {
          const { data: existing, error: fetchError } = await supabase
            .from('notifications')
            .select('*')
            .eq('id', entity_id)
            .eq('user_id', userId)
            .maybeSingle();

          if (fetchError) throw fetchError;
          if (
            !existing ||
            existing.user_id !== userId ||
            (insertPayload.title !== undefined && existing.title !== insertPayload.title) ||
            (insertPayload.type !== undefined && existing.type !== insertPayload.type)
          ) {
            throw new Error('Notification duplicate conflict: existing record does not match expected owner or identity.');
          }
          data = existing;
          error = null;
        }

        if (error || !data) throw error || new Error('Notification sync failed.');
        dataSync.notify({ entity: 'notifications', action: 'create', payload: data, suppressBanner: true });
      }
      break;
    }

    default:
      throw new Error(`Unsupported entity type: ${entity_type}`);
  }
}
