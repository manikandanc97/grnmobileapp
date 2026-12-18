import { supabase } from '@/lib/supabase';
import { Database } from '@/types/database';
import { createNotification } from './notifications';
import { offlineStorage } from './offlineStorage';
import { offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';
import {
  calculateRecordLaborCount,
  hasExtraLaborShifts,
  WORKER_ROLES,
  getRecordRoleRawRate,
  CustomWorkPreset,
  mergeCustomWorkPresets,
} from '@/lib/laborShifts';
import { dataSync } from '@/lib/dataSync';
import { dedupeInFlight, fetchAllSupabasePages, getWithShortTtl, invalidateRequestCache } from '@/lib/requestCache';
import { isDateLockedBySettlement } from '@/lib/weeklySalaryCalculations';
import type { WeeklyLabourSettlementRow } from '@/types/database';

export {
  WORKER_ROLES,
  DEFAULT_WORKER_ROLES,
  LABOR_TRADES,
  ALL_LABOR_TRADES,
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  calculateTradeCost,
  readLumpSumEntries,
  readCustomWorkEntries,
  getCustomWorkShifts,
  getCustomWorkShiftSummary,
  getRecordWorkSummary,
  getRecordRoleCount,
  getRecordRoleRawRate,
  getRecordRoleRateOrDefault,
} from '@/lib/laborShifts';

export const SITE_LABOR_COLUMNS =
  'id, owner_id, site_id, work_date, mason_count, mason_rate, men_helper_count, men_helper_rate, women_helper_count, women_helper_rate, painter_count, painter_rate, carpenter_count, carpenter_rate, plumber_count, plumber_rate, electrician_count, electrician_rate, bar_bender_count, bar_bender_rate, welder_count, welder_rate, flooring_count, flooring_rate, shift_counts, lump_sum_entries, created_at, updated_at';

export type SiteLaborDailyRow = Database['public']['Tables']['site_labor_daily']['Row'];
export type SiteLaborDailyInsert = Database['public']['Tables']['site_labor_daily']['Insert'];
export type SiteLaborDailyUpdate = Database['public']['Tables']['site_labor_daily']['Update'];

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

/**
 * Fetch labor summary for a specific site and date with account-isolated cache fallback
 */
export async function getSiteLaborByDate(
  siteId: string,
  dateStr: string,
  userId?: string
): Promise<SiteLaborDailyRow | null> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `labor_${siteId}_${dateStr}`;
  let localData: Partial<SiteLaborDailyRow> | null = null;

  if (currentUserId) {
    const cached = await offlineStorage.get<SiteLaborDailyRow>(currentUserId, cacheKey);
    if (cached) localData = cached.data;
  }

  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    return dedupeInFlight(currentUserId, cacheKey, async () => {
      try {
        const { data, error } = await supabase
          .from('site_labor_daily')
          .select(SITE_LABOR_COLUMNS)
          .eq('site_id', siteId)
          .eq('work_date', dateStr)
          .maybeSingle();

        if (error) {
          throw error;
        }
        if (!data) {
          // Record doesn't exist on server. Return local draft if user edited offline, else null
          return (localData as SiteLaborDailyRow) || null;
        }

        if (currentUserId) {
          await offlineStorage.set(currentUserId, cacheKey, data);
        }

        return {
          ...localData,
          ...data,
          painter_count: data.painter_count ?? localData?.painter_count ?? 0,
          painter_rate: data.painter_rate ?? localData?.painter_rate ?? 0,
          carpenter_count: data.carpenter_count ?? localData?.carpenter_count ?? 0,
          carpenter_rate: data.carpenter_rate ?? localData?.carpenter_rate ?? 0,
          plumber_count: data.plumber_count ?? localData?.plumber_count ?? 0,
          plumber_rate: data.plumber_rate ?? localData?.plumber_rate ?? 0,
          electrician_count: data.electrician_count ?? localData?.electrician_count ?? 0,
          electrician_rate: data.electrician_rate ?? localData?.electrician_rate ?? 0,
          bar_bender_count: data.bar_bender_count ?? localData?.bar_bender_count ?? 0,
          bar_bender_rate: data.bar_bender_rate ?? localData?.bar_bender_rate ?? 0,
          welder_count: data.welder_count ?? localData?.welder_count ?? 0,
          welder_rate: data.welder_rate ?? localData?.welder_rate ?? 0,
          flooring_count: data.flooring_count ?? localData?.flooring_count ?? 0,
          flooring_rate: data.flooring_rate ?? localData?.flooring_rate ?? 0,
        };
      } catch (err: any) {
        if (__DEV__) {
          console.warn('[siteLabor] Error fetching from remote, checking cache:', err);
        }
        if (localData) {
          return localData as SiteLaborDailyRow;
        }
        throw err;
      }
    });
  }

  // Offline: return local data
  return (localData as SiteLaborDailyRow) || null;
}

export interface SiteLaborHistoryOptions {
  limit?: number;
  pageSize?: number;
}

function dedupeLaborRowsById(rows: SiteLaborDailyRow[]): SiteLaborDailyRow[] {
  if (rows.length <= 1) return rows;
  const seen = new Set<string>();
  const out: SiteLaborDailyRow[] = [];
  for (const row of rows) {
    if (row.id && seen.has(row.id)) continue;
    if (row.id) seen.add(row.id);
    out.push(row);
  }
  return out;
}

function filterLaborHistoryRows(
  rows: SiteLaborDailyRow[],
  fromDate?: string,
  toDate?: string,
  limit?: number
): SiteLaborDailyRow[] {
  let filtered = rows;
  if (fromDate || toDate) {
    filtered = rows.filter((row) => {
      if (fromDate && row.work_date < fromDate) return false;
      if (toDate && row.work_date > toDate) return false;
      return true;
    });
  }
  if (typeof limit === 'number' && Number.isFinite(limit) && limit > 0) {
    return filtered.slice(0, Math.floor(limit));
  }
  return filtered;
}

/**
 * Fetch historical labor summaries for a specific site with deterministic pagination and offline fallback
 */
export async function getSiteLaborHistory(
  siteId: string,
  fromDate?: string,
  toDate?: string,
  userId?: string,
  options?: SiteLaborHistoryOptions
): Promise<SiteLaborDailyRow[]> {
  if (!siteId) return [];
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `labor_history_${siteId}`;
  const isConnected = networkStatus.getNetworkState().isConnected;
  const resolvedLimit =
    typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? Math.floor(options.limit)
      : undefined;

  if (isConnected) {
    const ttlKey = `site_labor_history_${siteId}_${fromDate || 'all'}_${toDate || 'all'}_${resolvedLimit ?? 'full'}`;
    return getWithShortTtl(
      currentUserId,
      ttlKey,
      10_000,
      async () => {
        try {
          const buildQuery = () => {
            let query = supabase
              .from('site_labor_daily')
              .select(SITE_LABOR_COLUMNS)
              .eq('site_id', siteId);

            if (currentUserId) {
              query = query.eq('owner_id', currentUserId);
            }
            if (fromDate) {
              query = query.gte('work_date', fromDate);
            }
            if (toDate) {
              query = query.lte('work_date', toDate);
            }
            return query
              .order('work_date', { ascending: false })
              .order('id', { ascending: false });
          };

          let historyData: SiteLaborDailyRow[];
          if (resolvedLimit !== undefined) {
            const firstQuery = buildQuery();
            if (resolvedLimit <= 1000 && typeof (firstQuery as any)?.range === 'function') {
              const { data, error } = await (firstQuery as any).range(0, resolvedLimit - 1);
              if (error) throw error;
              historyData = dedupeLaborRowsById((data || []) as SiteLaborDailyRow[]);
            } else if (typeof (firstQuery as any)?.limit === 'function') {
              const { data, error } = await (firstQuery as any).limit(resolvedLimit);
              if (error) throw error;
              historyData = dedupeLaborRowsById((data || []) as SiteLaborDailyRow[]).slice(0, resolvedLimit);
            } else {
              const allRows = await fetchAllSupabasePages<SiteLaborDailyRow>(buildQuery, options?.pageSize);
              historyData = dedupeLaborRowsById(allRows).slice(0, resolvedLimit);
            }
          } else {
            const allRows = await fetchAllSupabasePages<SiteLaborDailyRow>(buildQuery, options?.pageSize);
            historyData = dedupeLaborRowsById(allRows);
          }

          if (currentUserId && !fromDate && !toDate && resolvedLimit === undefined) {
            await offlineStorage.set(currentUserId, cacheKey, historyData);
          }
          return historyData;
        } catch (err) {
          if (__DEV__) {
            console.warn('[siteLabor] Error fetching history, trying cache:', err);
          }
          if (currentUserId) {
            const cached = await offlineStorage.get<SiteLaborDailyRow[]>(currentUserId, cacheKey);
            if (cached && cached.data) {
              return filterLaborHistoryRows(cached.data, fromDate, toDate, resolvedLimit);
            }
          }
          throw err;
        }
      },
      dataSync.isStale('site_labor'),
    );
  }

  // Offline
  if (currentUserId) {
    const cached = await offlineStorage.get<SiteLaborDailyRow[]>(currentUserId, cacheKey);
    if (cached && cached.data) {
      return filterLaborHistoryRows(cached.data, fromDate, toDate, resolvedLimit);
    }
  }
  return [];
}

/**
 * Helper to check if an error is due to missing columns in DB or PostgREST schema cache
 */
function isMissingColumnError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || err?.error?.code || '');
  const msg = String(err.message || err?.error?.message || '');
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist') ||
    msg.includes('Could not find')
  );
}

/**
 * Helper to strip optional extended columns if remote schema doesn't have them yet
 */
function toBaseInsert(data: SiteLaborDailyInsert): SiteLaborDailyInsert {
  return {
    owner_id: data.owner_id,
    site_id: data.site_id,
    work_date: data.work_date,
    mason_count: data.mason_count ?? 0,
    mason_rate: data.mason_rate ?? 0,
    men_helper_count: data.men_helper_count ?? 0,
    men_helper_rate: data.men_helper_rate ?? 0,
    women_helper_count: data.women_helper_count ?? 0,
    women_helper_rate: data.women_helper_rate ?? 0,
  };
}

/**
 * Helper to extract only defined base columns for update
 */
function toBaseUpdate(data: SiteLaborDailyUpdate): SiteLaborDailyUpdate {
  const payload: SiteLaborDailyUpdate = {};
  if (data.mason_count !== undefined) payload.mason_count = data.mason_count;
  if (data.mason_rate !== undefined) payload.mason_rate = data.mason_rate;
  if (data.men_helper_count !== undefined) payload.men_helper_count = data.men_helper_count;
  if (data.men_helper_rate !== undefined) payload.men_helper_rate = data.men_helper_rate;
  if (data.women_helper_count !== undefined) payload.women_helper_count = data.women_helper_count;
  if (data.women_helper_rate !== undefined) payload.women_helper_rate = data.women_helper_rate;
  if (data.work_date !== undefined) payload.work_date = data.work_date;
  if (data.site_id !== undefined) payload.site_id = data.site_id;
  if (data.owner_id !== undefined) payload.owner_id = data.owner_id;
  return payload;
}

async function reconcileLaborHistoryCache(
  currentUserId: string,
  siteId: string,
  row: SiteLaborDailyRow
): Promise<void> {
  if (!currentUserId || !siteId || !row?.work_date) return;
  const historyCacheKey = `labor_history_${siteId}`;
  const cached = await offlineStorage.get<SiteLaborDailyRow[]>(currentUserId, historyCacheKey);
  const existingList = Array.isArray(cached?.data) ? cached.data : [];
  const nextList = [
    row,
    ...existingList.filter((item) => item.work_date !== row.work_date && item.id !== row.id),
  ].sort((a, b) => (b.work_date || '').localeCompare(a.work_date || ''));
  await offlineStorage.set(currentUserId, historyCacheKey, nextList);
  invalidateRequestCache(`site_labor_history_${siteId}`, currentUserId);
}

async function assertDateNotSettled(
  userId: string,
  siteId?: string,
  workDate?: string
): Promise<void> {
  if (!userId || !siteId || !workDate) return;
  const cached = await offlineStorage.get<WeeklyLabourSettlementRow[]>(
    userId,
    `weekly_settlements_${siteId}`
  );
  const settlements = Array.isArray(cached?.data) ? cached.data : [];
  const locked = isDateLockedBySettlement(settlements, siteId, workDate);
  if (locked) {
    throw new Error(
      `Attendance for ${workDate} is locked because weekly salary (${locked.week_start} to ${locked.week_end}) has already been settled.`
    );
  }
}

/**
 * Create labor summary for a site on a specific date with offline queue support
 */
export async function createSiteLabor(data: SiteLaborDailyInsert, userId?: string): Promise<SiteLaborDailyRow> {
  const currentUserId = await resolveUserId(userId || data.owner_id);
  await assertDateNotSettled(currentUserId, data.site_id, data.work_date);
  const insertData = { ...data, owner_id: currentUserId };

  const cacheKey = `labor_${insertData.site_id}_${insertData.work_date}`;
  const isConnected = networkStatus.getNetworkState().isConnected;
  if (currentUserId && !isConnected) {
    await offlineStorage.set(currentUserId, cacheKey, insertData);
    await reconcileLaborHistoryCache(currentUserId, insertData.site_id, insertData as SiteLaborDailyRow);
  }

  if (!isConnected && currentUserId) {
    // Offline: queue mutation
    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'site_labor',
      entity_id: `${insertData.site_id}_${insertData.work_date}`,
      operation_type: 'create',
      payload: insertData,
    });
    dataSync.notify({ entity: 'site_labor', action: 'update', payload: insertData as any });
    return insertData as SiteLaborDailyRow;
  }

  try {
    const { data: result, error } = await supabase
      .from('site_labor_daily')
      .upsert([insertData], { onConflict: 'site_id,work_date' })
      .select()
      .single();

    if (error) throw error;
    const mergedResult = { ...insertData, ...result } as SiteLaborDailyRow;
    if (currentUserId) {
      await offlineStorage.set(currentUserId, cacheKey, result);
      await reconcileLaborHistoryCache(currentUserId, insertData.site_id, mergedResult);
    }
    const totalWorkers = calculateRecordLaborCount(insertData);
    createNotification({
      title: 'Daily Labor Recorded',
      message: `${totalWorkers} workers recorded for ${insertData.work_date}`,
      type: 'attendance',
      site_id: insertData.site_id,
    }).catch(() => {});

    dataSync.notify({ entity: 'site_labor', action: 'update', payload: result });
    return { ...insertData, ...result };
  } catch (err: any) {
    const isNetwork =
      err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout');

    if (isNetwork && currentUserId) {
      await offlineStorage.set(currentUserId, cacheKey, insertData);
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'site_labor',
        entity_id: `${insertData.site_id}_${insertData.work_date}`,
        operation_type: 'create',
        payload: insertData,
      });
      dataSync.notify({ entity: 'site_labor', action: 'update', payload: insertData as any });
      return insertData as SiteLaborDailyRow;
    }

    if (isMissingColumnError(err) && hasExtraLaborShifts(insertData)) {
      throw new Error('Unable to save shift details. Update the attendance database before saving half or extra shifts.');
    }
    if (isMissingColumnError(err) && String(err.message || '').includes('lump_sum_entries')) {
      const compatiblePayload = { ...insertData };
      delete compatiblePayload.lump_sum_entries;
      const { data: result, error } = await supabase.from('site_labor_daily')
        .upsert([compatiblePayload], { onConflict: 'site_id,work_date' }).select().single();
      if (error) throw error;
      if (currentUserId) await offlineStorage.set(currentUserId, cacheKey, result);
      dataSync.notify({ entity: 'site_labor', action: 'update', payload: result });
      return { ...insertData, ...result };
    }
    if (isMissingColumnError(err) && String(err.message || '').includes('shift_counts')) {
      const compatiblePayload = { ...insertData };
      delete compatiblePayload.shift_counts;
      const { data: result, error } = await supabase.from('site_labor_daily')
        .upsert([compatiblePayload], { onConflict: 'site_id,work_date' }).select().single();
      if (error) throw error;
      if (currentUserId) await offlineStorage.set(currentUserId, cacheKey, result);
      dataSync.notify({ entity: 'site_labor', action: 'update', payload: result });
      return result;
    }
    if (isMissingColumnError(err)) {
      console.warn('[siteLabor] Database missing extended worker columns, saving base columns:', err?.message || err);
      const basePayload = toBaseInsert(insertData);
      const { data: baseResult, error: baseError } = await supabase
        .from('site_labor_daily')
        .upsert([basePayload], { onConflict: 'site_id,work_date' })
        .select()
        .single();
      if (baseError) throw baseError;
      dataSync.notify({ entity: 'site_labor', action: 'update', payload: baseResult });
      return { ...insertData, ...baseResult };
    }
    throw err;
  }
}

/**
 * Update labor summary for a site on a specific date
 */
export async function updateSiteLabor(id: string, data: SiteLaborDailyUpdate, userId?: string): Promise<SiteLaborDailyRow> {
  const currentUserId = await resolveUserId(userId || data.owner_id);
  await assertDateNotSettled(currentUserId, data.site_id, data.work_date);
  const isConnected = networkStatus.getNetworkState().isConnected;
  const cacheKey = data.site_id && data.work_date ? `labor_${data.site_id}_${data.work_date}` : null;
  const previous = cacheKey && currentUserId
    ? await offlineStorage.get<SiteLaborDailyRow>(currentUserId, cacheKey)
    : null;
  const localUpdate = { ...previous?.data, ...data, id };

  if (data.site_id && data.work_date && currentUserId && !isConnected) {
    const cacheKey = `labor_${data.site_id}_${data.work_date}`;
    await offlineStorage.set(currentUserId, cacheKey, localUpdate);
    await reconcileLaborHistoryCache(currentUserId, data.site_id, localUpdate as SiteLaborDailyRow);
  }

  if (!isConnected && currentUserId) {
    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'site_labor',
      entity_id: id,
      operation_type: 'update',
      payload: data,
    });
    dataSync.notify({ entity: 'site_labor', action: 'update', payload: { ...data, id } as any });
    return localUpdate as SiteLaborDailyRow;
  }

  try {
    const { data: result, error } = await supabase
      .from('site_labor_daily')
      .update(data)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    if (data.site_id && data.work_date && currentUserId) {
      await offlineStorage.set(currentUserId, `labor_${data.site_id}_${data.work_date}`, result);
      await reconcileLaborHistoryCache(currentUserId, data.site_id, { ...data, ...result } as SiteLaborDailyRow);
    }
    dataSync.notify({ entity: 'site_labor', action: 'update', payload: result });
    return { ...data, ...result };
  } catch (err: any) {
    const isNetwork =
      err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout');

    if (isNetwork && currentUserId) {
      if (data.site_id && data.work_date) {
        await offlineStorage.set(currentUserId, `labor_${data.site_id}_${data.work_date}`, localUpdate);
      }
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'site_labor',
        entity_id: id,
        operation_type: 'update',
        payload: data,
      });
      dataSync.notify({ entity: 'site_labor', action: 'update', payload: { ...data, id } as any });
      return localUpdate as SiteLaborDailyRow;
    }

    if (isMissingColumnError(err) && hasExtraLaborShifts(data)) {
      throw new Error('Unable to save shift details. Update the attendance database before saving half or extra shifts.');
    }
    if (isMissingColumnError(err) && String(err.message || '').includes('lump_sum_entries')) {
      const compatiblePayload = { ...data };
      delete compatiblePayload.lump_sum_entries;
      const { data: result, error } = await supabase.from('site_labor_daily')
        .update(compatiblePayload).eq('id', id).select().single();
      if (error) throw error;
      if (cacheKey && currentUserId) await offlineStorage.set(currentUserId, cacheKey, result);
      dataSync.notify({ entity: 'site_labor', action: 'update', payload: result });
      return { ...data, ...result };
    }
    if (isMissingColumnError(err) && String(err.message || '').includes('shift_counts')) {
      const compatiblePayload = { ...data };
      delete compatiblePayload.shift_counts;
      const { data: result, error } = await supabase.from('site_labor_daily')
        .update(compatiblePayload).eq('id', id).select().single();
      if (error) throw error;
      if (cacheKey && currentUserId) await offlineStorage.set(currentUserId, cacheKey, result);
      dataSync.notify({ entity: 'site_labor', action: 'update', payload: result });
      return result;
    }
    if (isMissingColumnError(err)) {
      console.warn('[siteLabor] Database missing extended worker columns, updating base columns:', err?.message || err);
      const basePayload = toBaseUpdate(data);
      const { data: baseResult, error: baseError } = await supabase
        .from('site_labor_daily')
        .update(basePayload)
        .eq('id', id)
        .select()
        .single();
      if (baseError) throw baseError;
      dataSync.notify({ entity: 'site_labor', action: 'update', payload: baseResult });
      return { ...data, ...baseResult };
    }
    throw err;
  }
}

/**
 * Get most recent labor entry for a site (e.g. to prefill today's data)
 */
export async function getMostRecentSiteLabor(siteId: string): Promise<SiteLaborDailyRow | null> {
  const { data, error } = await supabase
    .from('site_labor_daily')
    .select(SITE_LABOR_COLUMNS)
    .eq('site_id', siteId)
    .order('work_date', { ascending: false })
    .limit(1)
    .single();

  if (error) {
    if (error.code === 'PGRST116') {
      return null;
    }
    throw error;
  }
  if (!data) return null;

  return {
    ...data,
    painter_count: data.painter_count ?? 0,
    painter_rate: data.painter_rate ?? 0,
    carpenter_count: data.carpenter_count ?? 0,
    carpenter_rate: data.carpenter_rate ?? 0,
    plumber_count: data.plumber_count ?? 0,
    plumber_rate: data.plumber_rate ?? 0,
    electrician_count: data.electrician_count ?? 0,
    electrician_rate: data.electrician_rate ?? 0,
    bar_bender_count: data.bar_bender_count ?? 0,
    bar_bender_rate: data.bar_bender_rate ?? 0,
    welder_count: data.welder_count ?? 0,
    welder_rate: data.welder_rate ?? 0,
    flooring_count: data.flooring_count ?? 0,
    flooring_rate: data.flooring_rate ?? 0,
  };
}

const WAGE_RATE_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Get site-specific default wage rates.
 * Refreshes from server when online if cache is missing, stale, or expired,
 * while falling back to site-isolated durable cache when offline.
 * Never retroactively alters historical attendance records.
 */
export async function getSiteWageRates(
  siteId: string,
  userId?: string,
  forceRefresh = false,
): Promise<Record<string, number>> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `site_wage_rates_${siteId}`;
  const cached = currentUserId
    ? await offlineStorage.get<Record<string, number>>(currentUserId, cacheKey)
    : null;

  const isConnected = networkStatus.getNetworkState().isConnected;
  const cachedAtMs = cached?.cachedAt ? Date.parse(cached.cachedAt) : NaN;
  const isExpired = !Number.isFinite(cachedAtMs) || Date.now() - cachedAtMs > WAGE_RATE_CACHE_TTL_MS;
  const shouldFetchOnline =
    isConnected && (forceRefresh || dataSync.isStale('site_labor') || !cached?.data || isExpired);

  if (shouldFetchOnline) {
    try {
      const recent = await getMostRecentSiteLabor(siteId);
      if (recent) {
        const rates: Record<string, number> = {};
        WORKER_ROLES.forEach((role) => {
          const val = getRecordRoleRawRate(recent, role.key);
          rates[role.rateKey] = Number.isFinite(val) && val > 0 ? val : role.defaultRate;
        });
        if (currentUserId) {
          await offlineStorage.set(currentUserId, cacheKey, rates);
        }
        return rates;
      }
    } catch (err) {
      if (__DEV__) {
        console.warn('[siteLabor] Error fetching recent rates for site:', siteId, err);
      }
    }
  }

  if (cached && cached.data) {
    return cached.data;
  }

  // Fallback to default roles
  const defaultRates: Record<string, number> = {};
  WORKER_ROLES.forEach((role) => {
    defaultRates[role.rateKey] = role.defaultRate;
  });
  return defaultRates;
}

/**
 * Save site-specific wage rates so that ONLY this particular site's default rates are updated.
 * Historical attendance records retain their own stored rates.
 */
export async function saveSiteWageRates(
  siteId: string,
  rates: Record<string, number>,
  userId?: string
): Promise<void> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `site_wage_rates_${siteId}`;

  if (currentUserId) {
    await offlineStorage.set(currentUserId, cacheKey, rates);
    invalidateRequestCache(`site_wage_rates_${siteId}`, currentUserId);
    invalidateRequestCache(`site_labor_`, currentUserId);
  }

  dataSync.notify({
    entity: 'site_labor',
    action: 'update',
    payload: { site_id: siteId, rates } as any,
  });
}

/**
 * Delete a daily labor attendance record for a site on a specific date.
 * Enforces owner/site scoping and supports offline queue + cache reconciliation.
 */
export async function deleteSiteLabor(
  id: string,
  siteId: string,
  workDate: string,
  userId?: string
): Promise<void> {
  const currentUserId = await resolveUserId(userId);
  if (!currentUserId) {
    throw new Error('Authentication required to delete attendance.');
  }
  await assertDateNotSettled(currentUserId, siteId, workDate);

  const cacheKey = `labor_${siteId}_${workDate}`;
  const historyCacheKey = `labor_history_${siteId}`;
  const isConnected = networkStatus.getNetworkState().isConnected;

  const reconcileLocalCaches = async () => {
    await offlineStorage.remove(currentUserId, cacheKey);
    const cachedHistory = await offlineStorage.get<SiteLaborDailyRow[]>(currentUserId, historyCacheKey);
    if (cachedHistory?.data) {
      const filtered = cachedHistory.data.filter(
        (row) => row.id !== id && row.work_date !== workDate
      );
      await offlineStorage.set(currentUserId, historyCacheKey, filtered);
    }
    invalidateRequestCache(`site_labor_history_${siteId}`, currentUserId);
    invalidateRequestCache(cacheKey, currentUserId);
  };

  if (!isConnected) {
    await reconcileLocalCaches();
    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'site_labor',
      entity_id: id,
      operation_type: 'delete',
      payload: { site_id: siteId, work_date: workDate },
    });
    dataSync.notify({ entity: 'site_labor', action: 'delete', payload: { id, site_id: siteId, work_date: workDate } as any });
    return;
  }

  try {
    const { error } = await supabase
      .from('site_labor_daily')
      .delete()
      .eq('id', id)
      .eq('owner_id', currentUserId)
      .eq('site_id', siteId);

    if (error) throw error;
    await reconcileLocalCaches();
    dataSync.notify({ entity: 'site_labor', action: 'delete', payload: { id, site_id: siteId, work_date: workDate } as any });
  } catch (err: any) {
    const isNetwork =
      err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout');

    if (isNetwork) {
      await reconcileLocalCaches();
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'site_labor',
        entity_id: id,
        operation_type: 'delete',
        payload: { site_id: siteId, work_date: workDate },
      });
      dataSync.notify({ entity: 'site_labor', action: 'delete', payload: { id, site_id: siteId, work_date: workDate } as any });
      return;
    }
    throw err;
  }
}

/**
 * Get reusable custom work presets for a specific site (owner- and site-isolated, offline-capable).
 */
export async function getSiteCustomWorks(
  siteId: string,
  userId?: string
): Promise<CustomWorkPreset[]> {
  const currentUserId = await resolveUserId(userId);
  if (!currentUserId || !siteId) return [];
  const cacheKey = `custom_labor_works_${siteId}`;
  const cached = await offlineStorage.get<CustomWorkPreset[]>(currentUserId, cacheKey);
  return Array.isArray(cached?.data) ? mergeCustomWorkPresets(cached.data) : [];
}

/**
 * Save reusable custom work presets for a specific site (owner- and site-isolated, offline-capable).
 */
export async function saveSiteCustomWorks(
  siteId: string,
  presets: CustomWorkPreset[],
  userId?: string
): Promise<CustomWorkPreset[]> {
  const currentUserId = await resolveUserId(userId);
  const merged = mergeCustomWorkPresets(presets);
  if (!currentUserId || !siteId) return merged;
  const cacheKey = `custom_labor_works_${siteId}`;
  await offlineStorage.set(currentUserId, cacheKey, merged);
  return merged;
}

