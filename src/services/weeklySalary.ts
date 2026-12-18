import { supabase } from '@/lib/supabase';
import {
  Json,
  SalaryWeekPreset,
  SiteSalarySettingRow,
  WeeklyLabourSettlementRow,
} from '@/types/database';
import {
  AdvanceDeductionItem,
  WorkGroupSummaryItem,
  DailyWageBreakdownItem,
  formatSalaryPeriodLabel,
  formatWorkGroupListDisplay,
  getPresetWeekConfig,
  resolveWorkGroupDisplayName,
  validateSalaryWeekConfig,
} from '@/lib/weeklySalaryCalculations';
import { roundCurrency } from '@/lib/finance';
import { dataSync } from '@/lib/dataSync';
import {
  bumpMutationEpoch,
  dedupeInFlight,
  fetchAllSupabasePages,
  getWithShortTtl,
  invalidateRequestCache,
} from '@/lib/requestCache';
import { offlineStorage } from './offlineStorage';
import { offlineQueue, generateUUID } from './offlineQueue';
import { networkStatus } from './networkStatus';
import {
  softDeleteExpense,
  upsertExpenseInOfflineCaches,
  type ExpenseWithSite,
} from './expenses';

const SALARY_SETTING_COLUMNS =
  'site_id, owner_id, week_preset, start_weekday, end_weekday, created_at, updated_at';

const SETTLEMENT_COLUMNS =
  'id, owner_id, site_id, week_start, week_end, week_preset, start_weekday, end_weekday, work_group, gross_wages, advances_deducted, net_paid, excess_advance, settlement_date, payment_method, notes, expense_id, advance_deductions, work_breakdown, daily_snapshot, idempotency_key, created_at, updated_at, deleted_at';

async function resolveUserId(userId?: string): Promise<string> {
  try {
    const authApi = (
      supabase as unknown as {
        auth?: {
          getSession?: () => Promise<{ data?: { session?: { user?: { id?: string } } } }>;
        };
      }
    )?.auth;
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

function isNetworkError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || '');
  return (
    msg.includes('Network request failed') ||
    msg.includes('Failed to fetch') ||
    msg.includes('timeout')
  );
}

function isMissingRelationError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '');
  const msg = String((err as { message?: string })?.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('Could not find the table')
  );
}

function isConstraintError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '');
  const msg = String((err as { message?: string })?.message || '');
  return code === '23514' || msg.includes('violates check constraint');
}

export async function getSiteSalarySetting(
  siteId: string,
  userId?: string
): Promise<SiteSalarySettingRow | null> {
  if (!siteId) return null;
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `salary_setting_${siteId}`;
  let cachedSetting: SiteSalarySettingRow | null = null;

  if (currentUserId) {
    const cached = await offlineStorage.get<SiteSalarySettingRow | null>(currentUserId, cacheKey);
    if (cached?.data) cachedSetting = cached.data;
  }

  const isConnected = networkStatus.getNetworkState().isConnected;
  if (!isConnected) {
    return cachedSetting;
  }

  return dedupeInFlight(currentUserId, cacheKey, async () => {
    try {
      const { data, error } = await supabase
        .from('site_salary_settings')
        .select(SALARY_SETTING_COLUMNS)
        .eq('site_id', siteId)
        .maybeSingle();

      if (error) {
        if (isMissingRelationError(error)) {
          return cachedSetting;
        }
        throw error;
      }

      if (currentUserId && data) {
        const serverRow = data as SiteSalarySettingRow;
        if (
          cachedSetting &&
          cachedSetting.week_preset === 'date_based' &&
          cachedSetting.updated_at > serverRow.updated_at
        ) {
          return cachedSetting;
        }
        await offlineStorage.set(currentUserId, cacheKey, serverRow);
      }
      return (data as SiteSalarySettingRow | null) ?? cachedSetting;
    } catch (err) {
      if (isNetworkError(err) || isMissingRelationError(err)) {
        return cachedSetting;
      }
      if (cachedSetting) return cachedSetting;
      throw err;
    }
  });
}

export interface SaveSiteSalarySettingInput {
  siteId: string;
  weekPreset: SalaryWeekPreset;
  startWeekday?: number;
  endWeekday?: number;
}

export async function saveSiteSalarySetting(
  input: SaveSiteSalarySettingInput,
  userId?: string
): Promise<SiteSalarySettingRow> {
  const siteId = (input.siteId || '').trim();
  if (!siteId) {
    throw new Error('Site is required.');
  }

  const config = getPresetWeekConfig(input.weekPreset, input.startWeekday, input.endWeekday);
  const validationError = validateSalaryWeekConfig(config);
  if (validationError) {
    throw new Error(validationError);
  }

  const currentUserId = await resolveUserId(userId);
  const now = new Date().toISOString();
  const cacheKey = `salary_setting_${siteId}`;
  const optimisticRow: SiteSalarySettingRow = {
    site_id: siteId,
    owner_id: currentUserId,
    week_preset: config.weekPreset,
    start_weekday: config.startWeekday,
    end_weekday: config.endWeekday,
    created_at: now,
    updated_at: now,
  };

  const payload = {
    site_id: siteId,
    owner_id: currentUserId,
    week_preset: config.weekPreset,
    start_weekday: config.startWeekday,
    end_weekday: config.endWeekday,
  };

  const isConnected = networkStatus.getNetworkState().isConnected;
  if (!isConnected && currentUserId) {
    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'site_salary_settings',
      entity_id: siteId,
      operation_type: 'update',
      payload,
      parent_id: siteId,
    });
    await offlineStorage.set(currentUserId, cacheKey, optimisticRow);
    invalidateRequestCache(`salary_setting_${siteId}`, currentUserId);
    return optimisticRow;
  }

  try {
    const { data, error } = await supabase
      .from('site_salary_settings')
      .upsert(payload, { onConflict: 'site_id' })
      .select(SALARY_SETTING_COLUMNS)
      .single();

    if (error) {
      if (config.weekPreset === 'date_based' && isConstraintError(error)) {
        if (currentUserId) {
          await offlineStorage.set(currentUserId, cacheKey, optimisticRow);
          invalidateRequestCache(`salary_setting_${siteId}`, currentUserId);
        }
        return optimisticRow;
      }
      throw error;
    }

    const saved = data as SiteSalarySettingRow;
    if (currentUserId) {
      await offlineStorage.set(currentUserId, cacheKey, saved);
      invalidateRequestCache(`salary_setting_${siteId}`, currentUserId);
    }
    return saved;
  } catch (err) {
    if (isNetworkError(err) && currentUserId) {
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'site_salary_settings',
        entity_id: siteId,
        operation_type: 'update',
        payload,
        parent_id: siteId,
      });
      await offlineStorage.set(currentUserId, cacheKey, optimisticRow);
      invalidateRequestCache(`salary_setting_${siteId}`, currentUserId);
      return optimisticRow;
    }
    throw err;
  }
}

export interface WeeklySettlementQueryOptions {
  fromDate?: string;
  toDate?: string;
  limit?: number;
  pageSize?: number;
}

function dedupeSettlementsById(rows: WeeklyLabourSettlementRow[]): WeeklyLabourSettlementRow[] {
  if (rows.length <= 1) return rows;
  const seen = new Set<string>();
  const out: WeeklyLabourSettlementRow[] = [];
  for (const row of rows) {
    if (row.id && seen.has(row.id)) continue;
    if (row.id) seen.add(row.id);
    out.push(row);
  }
  return out;
}

function filterCachedSettlements(
  rows: WeeklyLabourSettlementRow[],
  options?: WeeklySettlementQueryOptions
): WeeklyLabourSettlementRow[] {
  let filtered = rows.filter((s) => !s.deleted_at);
  if (options?.fromDate) {
    const fromDate = options.fromDate;
    filtered = filtered.filter((s) => s.week_end >= fromDate);
  }
  if (options?.toDate) {
    const toDate = options.toDate;
    filtered = filtered.filter((s) => s.week_start <= toDate);
  }
  if (typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0) {
    return filtered.slice(0, Math.floor(options.limit));
  }
  return filtered;
}

export async function getWeeklyLabourSettlements(
  siteId: string,
  userId?: string,
  options?: WeeklySettlementQueryOptions
): Promise<WeeklyLabourSettlementRow[]> {
  if (!siteId) return [];
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `weekly_settlements_${siteId}`;
  let cachedList: WeeklyLabourSettlementRow[] = [];
  const resolvedLimit =
    typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? Math.floor(options.limit)
      : undefined;

  if (currentUserId) {
    const cached = await offlineStorage.get<WeeklyLabourSettlementRow[]>(currentUserId, cacheKey);
    if (Array.isArray(cached?.data)) {
      cachedList = cached.data;
    }
  }

  const isConnected = networkStatus.getNetworkState().isConnected;
  if (!isConnected) {
    return filterCachedSettlements(cachedList, options);
  }

  const ttlKey = `weekly_settlements_ttl_${siteId}_${options?.fromDate || 'all'}_${options?.toDate || 'all'}_${resolvedLimit ?? 'full'}`;
  return getWithShortTtl(
    currentUserId,
    ttlKey,
    10_000,
    async () => {
      try {
        const buildQuery = () => {
          let query = supabase
            .from('weekly_labour_settlements')
            .select(SETTLEMENT_COLUMNS)
            .eq('site_id', siteId)
            .is('deleted_at', null);

          if (currentUserId) {
            query = query.eq('owner_id', currentUserId);
          }
          if (options?.fromDate) {
            query = query.gte('week_end', options.fromDate);
          }
          if (options?.toDate) {
            query = query.lte('week_start', options.toDate);
          }

          return query
            .order('week_start', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id', { ascending: false });
        };

        let rows: WeeklyLabourSettlementRow[];
        if (resolvedLimit !== undefined) {
          const firstQuery = buildQuery();
          if (resolvedLimit <= 1000 && typeof (firstQuery as any)?.range === 'function') {
            const { data, error } = await (firstQuery as any).range(0, resolvedLimit - 1);
            if (error) {
              if (isMissingRelationError(error)) {
                return filterCachedSettlements(cachedList, options);
              }
              throw error;
            }
            rows = dedupeSettlementsById((data as WeeklyLabourSettlementRow[]) || []);
          } else if (typeof (firstQuery as any)?.limit === 'function') {
            const { data, error } = await (firstQuery as any).limit(resolvedLimit);
            if (error) {
              if (isMissingRelationError(error)) {
                return filterCachedSettlements(cachedList, options);
              }
              throw error;
            }
            rows = dedupeSettlementsById((data as WeeklyLabourSettlementRow[]) || []).slice(0, resolvedLimit);
          } else {
            const allRows = await fetchAllSupabasePages<WeeklyLabourSettlementRow>(buildQuery, options?.pageSize);
            rows = dedupeSettlementsById(allRows).slice(0, resolvedLimit);
          }
        } else {
          const allRows = await fetchAllSupabasePages<WeeklyLabourSettlementRow>(buildQuery, options?.pageSize);
          rows = dedupeSettlementsById(allRows);
        }

        if (currentUserId) {
          // Merge any locally pending offline settlements not yet on server
          const serverIds = new Set(rows.map((r) => r.id));
          const localOnly = filterCachedSettlements(cachedList, {
            fromDate: options?.fromDate,
            toDate: options?.toDate,
          }).filter((r) => !serverIds.has(r.id));
          const merged = [...localOnly, ...rows];
          if (!options?.fromDate && !options?.toDate && resolvedLimit === undefined) {
            await offlineStorage.set(currentUserId, cacheKey, merged);
          }
          return resolvedLimit !== undefined ? merged.slice(0, resolvedLimit) : merged;
        }
        return rows;
      } catch (err) {
        if (isMissingRelationError(err)) {
          return filterCachedSettlements(cachedList, options);
        }
        if (isNetworkError(err)) {
          return filterCachedSettlements(cachedList, options);
        }
        if (cachedList.length > 0) return filterCachedSettlements(cachedList, options);
        throw err;
      }
    },
    dataSync.isStale('site_labor')
  );
}

export interface RecordWeeklySettlementInput {
  settlementId?: string;
  expenseId?: string;
  idempotencyKey?: string;
  siteId: string;
  siteName?: string;
  weekStart: string;
  weekEnd: string;
  weekPreset: SalaryWeekPreset;
  startWeekday: number;
  endWeekday: number;
  workGroup?: string;
  grossWages: number;
  advancesDeducted: number;
  netPaid: number;
  excessAdvance: number;
  settlementDate: string;
  paymentMethod?: string;
  notes?: string | null;
  advanceDeductions: AdvanceDeductionItem[];
  workBreakdown: WorkGroupSummaryItem[];
  dailySnapshot: DailyWageBreakdownItem[];
}

export async function recordWeeklyLabourSettlement(
  input: RecordWeeklySettlementInput,
  userId?: string
): Promise<WeeklyLabourSettlementRow> {
  const siteId = (input.siteId || '').trim();
  if (!siteId) throw new Error('Site is required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekStart) || !/^\d{4}-\d{2}-\d{2}$/.test(input.weekEnd)) {
    throw new Error('Valid week start and end dates are required.');
  }
  if (input.weekEnd < input.weekStart) {
    throw new Error('Week end date cannot be before week start date.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.settlementDate)) {
    throw new Error('Valid settlement date is required.');
  }

  const grossWages = roundCurrency(Math.max(0, input.grossWages));
  const advancesDeducted = roundCurrency(Math.max(0, input.advancesDeducted));
  const netPaid = roundCurrency(Math.max(0, input.netPaid));
  const excessAdvance = roundCurrency(Math.max(0, input.excessAdvance));
  const workGroup = (input.workGroup || 'all').trim() || 'all';
  const paymentMethod = (input.paymentMethod || 'Cash').trim() || 'Cash';
  const notes = input.notes?.trim() || null;

  const currentUserId = await resolveUserId(userId);
  const existingList = await getWeeklyLabourSettlements(siteId, currentUserId).catch(() => []);
  const idempotencyKey = (input.idempotencyKey || '').trim() || `wls_${input.settlementId || generateUUID()}`;

  const idempotentHit = existingList.find(
    (s) => !s.deleted_at && s.idempotency_key === idempotencyKey
  );
  if (idempotentHit) {
    return idempotentHit;
  }

  const settlementId = (input.settlementId || '').trim() || generateUUID();
  const expenseId = netPaid > 0 ? (input.expenseId || '').trim() || generateUUID() : null;
  const now = new Date().toISOString();

  const rpcParams = {
    p_settlement_id: settlementId,
    p_expense_id: expenseId,
    p_site_id: siteId,
    p_week_start: input.weekStart,
    p_week_end: input.weekEnd,
    p_week_preset: input.weekPreset,
    p_start_weekday: input.startWeekday,
    p_end_weekday: input.endWeekday,
    p_work_group: workGroup,
    p_gross_wages: grossWages,
    p_advances_deducted: advancesDeducted,
    p_net_paid: netPaid,
    p_excess_advance: excessAdvance,
    p_settlement_date: input.settlementDate,
    p_payment_method: paymentMethod,
    p_notes: notes,
    p_advance_deductions: input.advanceDeductions as unknown as Json,
    p_work_breakdown: input.workBreakdown as unknown as Json,
    p_daily_snapshot: input.dailySnapshot as unknown as Json,
    p_idempotency_key: idempotencyKey,
  };

  const optimisticSettlement: WeeklyLabourSettlementRow = {
    id: settlementId,
    owner_id: currentUserId,
    site_id: siteId,
    week_start: input.weekStart,
    week_end: input.weekEnd,
    week_preset: input.weekPreset,
    start_weekday: input.startWeekday,
    end_weekday: input.endWeekday,
    work_group: workGroup,
    gross_wages: grossWages,
    advances_deducted: advancesDeducted,
    net_paid: netPaid,
    excess_advance: excessAdvance,
    settlement_date: input.settlementDate,
    payment_method: paymentMethod,
    notes,
    expense_id: expenseId,
    advance_deductions: input.advanceDeductions as unknown as Json,
    work_breakdown: input.workBreakdown as unknown as Json,
    daily_snapshot: input.dailySnapshot as unknown as Json,
    idempotency_key: idempotencyKey,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  const formatBatchVendorLabel = (
    breakdown: readonly WorkGroupSummaryItem[],
    wg: string,
    wStart: string,
    wEnd: string
  ): string => {
    const labels = breakdown
      .filter((item) => (item.salaryPayment ?? item.amount ?? 0) > 0 || (item.advancesDeducted ?? 0) > 0)
      .map((item) => resolveWorkGroupDisplayName(item.label || item.key))
      .filter(Boolean);
    const weekStr = formatSalaryPeriodLabel(wStart, wEnd);
    if (labels.length > 0) {
      return `${formatWorkGroupListDisplay(labels)} · ${weekStr}`;
    }
    return wg === 'all'
      ? `Weekly Labour · ${weekStr}`
      : `${formatWorkGroupListDisplay(wg) || 'Weekly Labour'} · ${weekStr}`;
  };

  const buildOptimisticExpense = (expId: string): ExpenseWithSite => ({
    id: expId,
    owner_id: currentUserId,
    site_id: siteId,
    title: 'Weekly Salary',
    amount: netPaid,
    category: 'Labor',
    expense_date: input.settlementDate,
    vendor: formatBatchVendorLabel(input.workBreakdown, workGroup, input.weekStart, input.weekEnd),
    payment_method: paymentMethod,
    payment_status: 'Paid',
    reference: null,
    notes,
    entry_kind: 'labour_settlement',
    entry_mode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    linked_material_id: null,
    linked_expense_id: null,
    linked_cash_transaction_id: null,
    created_at: now,
    updated_at: now,
    deleted_at: null,
    sites: { name: input.siteName || 'Site' },
  });

  const persistLocalCaches = async (saved: WeeklyLabourSettlementRow) => {
    if (!currentUserId) return;
    const cacheKey = `weekly_settlements_${siteId}`;
    const prev = await offlineStorage.get<WeeklyLabourSettlementRow[]>(currentUserId, cacheKey);
    const prevList = Array.isArray(prev?.data) ? prev.data : [];
    const nextList = [saved, ...prevList.filter((s) => s.id !== saved.id)];
    await offlineStorage.set(currentUserId, cacheKey, nextList);
    invalidateRequestCache(`weekly_settlements_ttl_${siteId}`, currentUserId);

    if (saved.net_paid > 0 && saved.expense_id) {
      bumpMutationEpoch(currentUserId, 'expenses');
      const expRow = buildOptimisticExpense(saved.expense_id);
      await upsertExpenseInOfflineCaches(currentUserId, expRow);
      invalidateRequestCache('expenses_', currentUserId);
      invalidateRequestCache('dashboard_', currentUserId);
      dataSync.notify({ entity: 'expenses', action: 'create', payload: expRow });
    }
    dataSync.notify({ entity: 'site_labor', action: 'update', payload: saved });
  };

  const isConnected = networkStatus.getNetworkState().isConnected;
  if (!isConnected && currentUserId) {
    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'weekly_labour_settlements',
      entity_id: settlementId,
      operation_type: 'create',
      payload: rpcParams,
      idempotency_key: idempotencyKey,
      parent_id: siteId,
    });
    await persistLocalCaches(optimisticSettlement);
    return optimisticSettlement;
  }

  try {
    const { data, error } = await supabase.rpc('record_weekly_labour_settlement', rpcParams);
    if (error) throw error;

    const saved = data as WeeklyLabourSettlementRow;
    await persistLocalCaches(saved);
    return saved;
  } catch (err) {
    if (isNetworkError(err) && currentUserId) {
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'weekly_labour_settlements',
        entity_id: settlementId,
        operation_type: 'create',
        payload: rpcParams,
        idempotency_key: idempotencyKey,
        parent_id: siteId,
      });
      await persistLocalCaches(optimisticSettlement);
      return optimisticSettlement;
    }
    throw err;
  }
}

function isMissingRpcError(err: unknown): boolean {
  const obj = err as { code?: string; message?: string } | null;
  const code = obj?.code ?? '';
  const msg = obj?.message ?? '';
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('Could not find the function') ||
    msg.includes('does not exist')
  );
}

async function reconcileReversedSettlementCaches(params: {
  userId: string;
  siteId: string;
  settlementId: string;
  expenseId?: string | null;
}): Promise<void> {
  const { userId, siteId, settlementId, expenseId } = params;
  const cacheKey = `weekly_settlements_${siteId}`;
  const prev = await offlineStorage.get<WeeklyLabourSettlementRow[]>(userId, cacheKey);
  const prevList = Array.isArray(prev?.data) ? prev.data : [];
  await offlineStorage.set(
    userId,
    cacheKey,
    prevList.filter((s) => s.id !== settlementId),
  );
  invalidateRequestCache(`weekly_settlements_ttl_${siteId}`, userId);
  invalidateRequestCache(`site_labor_history_${siteId}`, userId);

  if (expenseId) {
    bumpMutationEpoch(userId, 'expenses');
    const allCached = await offlineStorage.get<ExpenseWithSite[]>(userId, 'expenses_all');
    if (Array.isArray(allCached?.data)) {
      await offlineStorage.set(
        userId,
        'expenses_all',
        allCached.data.filter((e) => e.id !== expenseId),
      );
    }
    const siteCached = await offlineStorage.get<ExpenseWithSite[]>(userId, `expenses_${siteId}`);
    if (Array.isArray(siteCached?.data)) {
      await offlineStorage.set(
        userId,
        `expenses_${siteId}`,
        siteCached.data.filter((e) => e.id !== expenseId),
      );
    }
    await offlineStorage.remove(userId, `expense_${expenseId}`);
    invalidateRequestCache('expenses_', userId);
    invalidateRequestCache('dashboard_', userId);
    dataSync.notify({ entity: 'expenses', action: 'delete', payload: { id: expenseId } });
  }

  dataSync.notify({ entity: 'site_labor', action: 'invalidate' });
}

/**
 * Reverses an active weekly labour settlement by soft-deleting the settlement
 * and its linked Site Accounts expense, preserving audit history and unlocking
 * linked attendance and advance allocations.
 */
export async function reverseWeeklyLabourSettlement(
  params: {
    settlement: WeeklyLabourSettlementRow;
    reason?: string;
  },
  userId?: string,
): Promise<void> {
  const currentUserId = await resolveUserId(userId);
  if (!currentUserId) {
    throw new Error('Authentication required to reverse a weekly settlement.');
  }
  if (!networkStatus.getNetworkState().isConnected) {
    throw new Error('Connect to the internet to reverse a weekly salary settlement.');
  }

  const { settlement, reason } = params;
  const cleanReason = reason?.trim() || null;

  const { error } = await supabase.rpc('reverse_weekly_labour_settlement' as any, {
    p_settlement_id: settlement.id,
    p_reason: cleanReason,
  });

  if (error) {
    if (!isMissingRpcError(error)) {
      throw error;
    }

    const nowIso = new Date().toISOString();
    const updatedNotes = cleanReason
      ? settlement.notes?.trim()
        ? `${settlement.notes.trim()} | [Reversed: ${cleanReason}]`
        : `[Reversed: ${cleanReason}]`
      : settlement.notes;

    const { error: updateErr } = await supabase
      .from('weekly_labour_settlements')
      .update({
        deleted_at: nowIso,
        notes: updatedNotes,
        updated_at: nowIso,
      })
      .eq('id', settlement.id)
      .eq('owner_id', currentUserId)
      .is('deleted_at', null);

    if (updateErr) throw updateErr;

    if (settlement.expense_id) {
      await softDeleteExpense(settlement.expense_id, currentUserId);
    }
  }

  await reconcileReversedSettlementCaches({
    userId: currentUserId,
    siteId: settlement.site_id,
    settlementId: settlement.id,
    expenseId: settlement.expense_id,
  });
}

export interface CorrectWeeklySettlementInput {
  oldSettlement: WeeklyLabourSettlementRow;
  siteName?: string;
  grossWages: number;
  advancesDeducted: number;
  netPaid: number;
  excessAdvance: number;
  settlementDate: string;
  paymentMethod?: string;
  notes?: string;
  advanceDeductions: AdvanceDeductionItem[];
  workBreakdown: WorkGroupSummaryItem[];
  dailySnapshot: DailyWageBreakdownItem[];
  idempotencyKey?: string;
}

/**
 * Atomically replaces an active weekly labour settlement with recalculated
 * attendance, advance allocations, and payment metadata while preserving audit history.
 */
export async function correctWeeklyLabourSettlement(
  input: CorrectWeeklySettlementInput,
  userId?: string,
): Promise<WeeklyLabourSettlementRow> {
  const currentUserId = await resolveUserId(userId);
  if (!currentUserId) {
    throw new Error('Authentication required to correct a weekly settlement.');
  }
  if (!networkStatus.getNetworkState().isConnected) {
    throw new Error('Connect to the internet to edit a weekly salary settlement.');
  }

  const { oldSettlement } = input;
  const newSettlementId = generateUUID();
  const newExpenseId = generateUUID();
  const idempotencyKey =
    input.idempotencyKey?.trim() ||
    `correct_${oldSettlement.id}_${Date.now()}`;

  const grossWages = roundCurrency(input.grossWages);
  const advancesDeducted = roundCurrency(input.advancesDeducted);
  const netPaid = roundCurrency(input.netPaid);
  const excessAdvance = roundCurrency(input.excessAdvance);

  const { data, error } = await supabase.rpc('correct_weekly_labour_settlement' as any, {
    p_old_settlement_id: oldSettlement.id,
    p_new_settlement_id: newSettlementId,
    p_new_expense_id: newExpenseId,
    p_settlement_date: input.settlementDate,
    p_payment_method: input.paymentMethod?.trim() || 'Cash',
    p_notes: input.notes?.trim() || null,
    p_gross_wages: grossWages,
    p_advances_deducted: advancesDeducted,
    p_net_paid: netPaid,
    p_excess_advance: excessAdvance,
    p_advance_deductions: input.advanceDeductions as unknown as Json,
    p_work_breakdown: input.workBreakdown as unknown as Json,
    p_daily_snapshot: input.dailySnapshot as unknown as Json,
    p_idempotency_key: idempotencyKey,
  });

  if (error) {
    if (!isMissingRpcError(error)) {
      throw error;
    }

    await reverseWeeklyLabourSettlement(
      { settlement: oldSettlement, reason: 'Superseded by settlement correction' },
      currentUserId,
    );

    return recordWeeklyLabourSettlement(
      {
        siteId: oldSettlement.site_id,
        siteName: input.siteName,
        weekStart: oldSettlement.week_start,
        weekEnd: oldSettlement.week_end,
        weekPreset: oldSettlement.week_preset as SalaryWeekPreset,
        startWeekday: oldSettlement.start_weekday,
        endWeekday: oldSettlement.end_weekday,
        workGroup: oldSettlement.work_group,
        grossWages,
        advancesDeducted,
        netPaid,
        excessAdvance,
        settlementDate: input.settlementDate,
        paymentMethod: input.paymentMethod?.trim() || 'Cash',
        notes: input.notes?.trim() || undefined,
        advanceDeductions: input.advanceDeductions,
        workBreakdown: input.workBreakdown,
        dailySnapshot: input.dailySnapshot,
        idempotencyKey,
      },
      currentUserId,
    );
  }

  const saved = data as WeeklyLabourSettlementRow;
  await reconcileReversedSettlementCaches({
    userId: currentUserId,
    siteId: oldSettlement.site_id,
    settlementId: oldSettlement.id,
    expenseId: oldSettlement.expense_id,
  });

  const cacheKey = `weekly_settlements_${oldSettlement.site_id}`;
  const prev = await offlineStorage.get<WeeklyLabourSettlementRow[]>(currentUserId, cacheKey);
  const prevList = Array.isArray(prev?.data) ? prev.data : [];
  await offlineStorage.set(currentUserId, cacheKey, [
    saved,
    ...prevList.filter((s) => s.id !== saved.id && s.id !== oldSettlement.id),
  ]);
  invalidateRequestCache(`weekly_settlements_ttl_${oldSettlement.site_id}`, currentUserId);

  if (saved.net_paid > 0 && saved.expense_id) {
    const breakdownItems = Array.isArray(saved.work_breakdown)
      ? (saved.work_breakdown as unknown as WorkGroupSummaryItem[])
      : [];
    const groupLabels = breakdownItems
      .filter((b) => b && typeof b.label === 'string' && ((b.salaryPayment ?? b.amount ?? 0) > 0 || (b.advancesDeducted ?? 0) > 0))
      .map((b) => resolveWorkGroupDisplayName(b.label || b.key));
    const weekStr = formatSalaryPeriodLabel(saved.week_start, saved.week_end);
    const vendorLabel =
      groupLabels.length > 0
        ? `${formatWorkGroupListDisplay(groupLabels)} · ${weekStr}`
        : saved.work_group === 'all'
          ? `Weekly Labour · ${weekStr}`
          : `${formatWorkGroupListDisplay(saved.work_group) || 'Weekly Labour'} · ${weekStr}`;

    const expRow: ExpenseWithSite = {
      id: saved.expense_id,
      owner_id: currentUserId,
      site_id: saved.site_id,
      title: 'Weekly Salary',
      amount: saved.net_paid,
      category: 'Labor',
      expense_date: saved.settlement_date,
      vendor: vendorLabel,
      payment_method: saved.payment_method || 'Cash',
      payment_status: 'Paid',
      reference: null,
      notes: saved.notes,
      entry_kind: 'labour_settlement',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      created_at: saved.created_at,
      updated_at: saved.updated_at,
      deleted_at: null,
      sites: { name: input.siteName || 'Site' },
    };
    await upsertExpenseInOfflineCaches(currentUserId, expRow);
    invalidateRequestCache('expenses_', currentUserId);
    invalidateRequestCache('dashboard_', currentUserId);
    dataSync.notify({ entity: 'expenses', action: 'create', payload: expRow });
  }
  dataSync.notify({ entity: 'site_labor', action: 'update', payload: saved });

  return saved;
}
