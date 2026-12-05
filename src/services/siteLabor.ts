import { supabase } from '@/lib/supabase';
import { Database } from '@/types/database';
import { createNotification } from './notifications';
import { offlineStorage } from './offlineStorage';
import { offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';
import { calculateRecordLaborCount, hasExtraLaborShifts, WORKER_ROLES } from '@/lib/laborShifts';
import { dataSync } from '@/lib/dataSync';
import { dedupeInFlight, getWithShortTtl, invalidateRequestCache } from '@/lib/requestCache';

export {
  WORKER_ROLES,
  LABOR_TRADES,
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  calculateTradeCost,
  readLumpSumEntries,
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

/**
 * Fetch historical labor summaries for a specific site with offline fallback
 */
export async function getSiteLaborHistory(
  siteId: string,
  fromDate?: string,
  toDate?: string,
  userId?: string
): Promise<SiteLaborDailyRow[]> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `labor_history_${siteId}`;
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    const ttlKey = `site_labor_history_${siteId}_${fromDate || 'all'}_${toDate || 'all'}`;
    return getWithShortTtl(
      currentUserId,
      ttlKey,
      10_000,
      async () => {
        try {
          let query = supabase
            .from('site_labor_daily')
            .select(SITE_LABOR_COLUMNS)
            .eq('site_id', siteId)
            .order('work_date', { ascending: false });

          if (fromDate) {
            query = query.gte('work_date', fromDate);
          }
          if (toDate) {
            query = query.lte('work_date', toDate);
          }

          const { data, error } = await query;
          if (error) throw error;

          const historyData = data || [];
          if (currentUserId && !fromDate && !toDate) {
            await offlineStorage.set(currentUserId, cacheKey, historyData);
          }
          return historyData;
        } catch (err) {
          if (__DEV__) {
            console.warn('[siteLabor] Error fetching history, trying cache:', err);
          }
          if (currentUserId) {
            const cached = await offlineStorage.get<SiteLaborDailyRow[]>(currentUserId, cacheKey);
            if (cached && cached.data) return cached.data;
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
    if (cached && cached.data) return cached.data;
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

/**
 * Create labor summary for a site on a specific date with offline queue support
 */
export async function createSiteLabor(data: SiteLaborDailyInsert, userId?: string): Promise<SiteLaborDailyRow> {
  const currentUserId = await resolveUserId(userId || data.owner_id);
  const insertData = { ...data, owner_id: currentUserId };

  const cacheKey = `labor_${insertData.site_id}_${insertData.work_date}`;
  const isConnected = networkStatus.getNetworkState().isConnected;
  if (currentUserId && !isConnected) {
    await offlineStorage.set(currentUserId, cacheKey, insertData);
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
    if (currentUserId) await offlineStorage.set(currentUserId, cacheKey, result);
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
  const isConnected = networkStatus.getNetworkState().isConnected;
  const cacheKey = data.site_id && data.work_date ? `labor_${data.site_id}_${data.work_date}` : null;
  const previous = cacheKey && currentUserId
    ? await offlineStorage.get<SiteLaborDailyRow>(currentUserId, cacheKey)
    : null;
  const localUpdate = { ...previous?.data, ...data, id };

  if (data.site_id && data.work_date && currentUserId && !isConnected) {
    const cacheKey = `labor_${data.site_id}_${data.work_date}`;
    await offlineStorage.set(currentUserId, cacheKey, localUpdate);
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
          const val = Number((recent as any)[role.rateKey]);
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

