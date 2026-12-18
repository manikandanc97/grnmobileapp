import { supabase } from '@/lib/supabase';
import { Database } from '@/types/database';
import { offlineStorage } from './offlineStorage';
import { networkStatus } from './networkStatus';
import { dataSync } from '@/lib/dataSync';
import { fetchAllSupabasePages, getWithShortTtl } from '@/lib/requestCache';
import { resolveUserId } from '@/lib/supabaseHelpers';

export const SITE_LABOR_COLUMNS =
  'id, owner_id, site_id, work_date, mason_count, mason_rate, men_helper_count, men_helper_rate, women_helper_count, women_helper_rate, painter_count, painter_rate, carpenter_count, carpenter_rate, plumber_count, plumber_rate, electrician_count, electrician_rate, bar_bender_count, bar_bender_rate, welder_count, welder_rate, flooring_count, flooring_rate, shift_counts, lump_sum_entries, created_at, updated_at';

export type SiteLaborDailyRow = Database['public']['Tables']['site_labor_daily']['Row'];
export type SiteLaborDailyInsert = Database['public']['Tables']['site_labor_daily']['Insert'];
export type SiteLaborDailyUpdate = Database['public']['Tables']['site_labor_daily']['Update'];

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
  limit?: number,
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
 * Fetch labor summary for a specific site and date with account-isolated cache fallback
 */
export async function getSiteLaborByDate(
  siteId: string,
  dateStr: string,
  userId?: string,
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
    return getWithShortTtl(
      currentUserId,
      cacheKey,
      10_000,
      async () => {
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
      },
      dataSync.isStale('site_labor'),
    );
  }

  // Offline: return local data
  return (localData as SiteLaborDailyRow) || null;
}

/**
 * Fetch historical labor summaries for a specific site with deterministic pagination and offline fallback
 */
export async function getSiteLaborHistory(
  siteId: string,
  fromDate?: string,
  toDate?: string,
  userId?: string,
  options?: SiteLaborHistoryOptions,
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
              historyData = dedupeLaborRowsById((data || []) as SiteLaborDailyRow[]).slice(
                0,
                resolvedLimit,
              );
            } else {
              const allRows = await fetchAllSupabasePages<SiteLaborDailyRow>(
                buildQuery,
                options?.pageSize,
              );
              historyData = dedupeLaborRowsById(allRows).slice(0, resolvedLimit);
            }
          } else {
            const allRows = await fetchAllSupabasePages<SiteLaborDailyRow>(
              buildQuery,
              options?.pageSize,
            );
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
 * Get most recent labor entry for a site (e.g. to prefill today's data)
 */
export async function getMostRecentSiteLabor(siteId: string): Promise<SiteLaborDailyRow | null> {
  const { data, error } = await supabase
    .from('site_labor_daily')
    .select(SITE_LABOR_COLUMNS)
    .eq('site_id', siteId)
    .order('work_date', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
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
