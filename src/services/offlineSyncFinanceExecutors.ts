import { supabase } from '@/lib/supabase';
import { dataSync } from '@/lib/dataSync';
import { normalizeExpenseCategory, toLegacyExpenseCategory } from '@/lib/constants/expenses';
import type { QueuedOperation } from './offlineQueue';
import { reconcileCashCache, reconcileExpenseCache } from './offlineSyncReconcile';

export async function executeExpenseSync(op: QueuedOperation, userId: string): Promise<void> {
  const { operation_type, entity_id, payload } = op;
  if (operation_type === 'create') {
    let insertPayload = {
      id: entity_id,
      owner_id: userId,
      ...payload,
      category:
        (payload as any)?.category === null
          ? null
          : normalizeExpenseCategory((payload as any)?.category),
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

    if (
      error &&
      (error.code === '23514' || error.message?.includes('expenses_category_check')) &&
      (payload as any)?.category
    ) {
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
}

export async function executeSiteLaborSync(op: QueuedOperation, userId: string): Promise<void> {
  const { operation_type, entity_id, payload } = op;
  if (operation_type === 'delete') {
    const { error } = await supabase
      .from('site_labor_daily')
      .delete()
      .eq('id', entity_id)
      .eq('owner_id', userId);
    if (error) throw error;
    dataSync.notify({
      entity: 'site_labor',
      action: 'delete',
      payload: { id: entity_id, ...payload },
    });
    return;
  }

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
}

export async function executeSalarySettingSync(op: QueuedOperation, userId: string): Promise<void> {
  const { entity_id, payload } = op;
  const upsertPayload = {
    ...payload,
    site_id: payload?.site_id || entity_id,
    owner_id: userId,
  };
  const { error } = await supabase
    .from('site_salary_settings')
    .upsert(upsertPayload, { onConflict: 'site_id' });
  if (error) throw error;
}

export async function executeWeeklySettlementSync(op: QueuedOperation): Promise<void> {
  const { data, error } = await supabase.rpc('record_weekly_labour_settlement', op.payload);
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
}

export async function executeSiteCashSync(op: QueuedOperation, userId: string): Promise<void> {
  const { operation_type, entity_id, payload } = op;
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
}

export async function executeNotificationSync(op: QueuedOperation, userId: string): Promise<void> {
  if (op.operation_type !== 'create') return;
  const insertPayload = {
    id: op.entity_id,
    ...op.payload,
    user_id: userId,
  };
  (dataSync as any).markLocalNotification?.(op.entity_id);
  let { data, error } = await supabase
    .from('notifications')
    .insert(insertPayload)
    .select()
    .single();

  if (error?.code === '23505') {
    const { data: existing, error: fetchError } = await supabase
      .from('notifications')
      .select('*')
      .eq('id', op.entity_id)
      .eq('user_id', userId)
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (
      !existing ||
      existing.user_id !== userId ||
      (insertPayload.title !== undefined && existing.title !== insertPayload.title) ||
      (insertPayload.type !== undefined && existing.type !== insertPayload.type)
    ) {
      throw new Error(
        'Notification duplicate conflict: existing record does not match expected owner or identity.',
      );
    }
    data = existing;
    error = null;
  }

  if (error || !data) throw error || new Error('Notification sync failed.');
  dataSync.notify({
    entity: 'notifications',
    action: 'create',
    payload: data,
    suppressBanner: true,
  });
}
