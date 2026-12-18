import { supabase } from '@/lib/supabase';
import { hasExtraLaborShifts } from '@/lib/laborShifts';
import { dataSync } from '@/lib/dataSync';
import { offlineStorage } from './offlineStorage';
import type {
  SiteLaborDailyInsert,
  SiteLaborDailyRow,
  SiteLaborDailyUpdate,
} from './siteLaborQueries';

/**
 * Helper to check if an error is due to missing columns in DB or PostgREST schema cache
 */
export function isMissingColumnError(err: any): boolean {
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

export async function executeLaborWriteWithLegacyFallback<
  T extends SiteLaborDailyInsert | SiteLaborDailyUpdate,
>(params: {
  err: any;
  payload: T;
  currentUserId: string;
  cacheKey: string | null;
  executeWrite: (compatPayload: T) => Promise<{ data: any; error: any }>;
}): Promise<SiteLaborDailyRow> {
  const { err, payload, currentUserId, cacheKey, executeWrite } = params;

  if (!isMissingColumnError(err)) {
    throw err;
  }

  if (hasExtraLaborShifts(payload)) {
    throw new Error(
      'Unable to save shift details. Update the attendance database before saving half or extra shifts.',
    );
  }

  const errMsg = String(err.message || '');
  if (errMsg.includes('lump_sum_entries')) {
    const compatiblePayload = { ...payload };
    delete compatiblePayload.lump_sum_entries;
    const { data: result, error } = await executeWrite(compatiblePayload);
    if (error) throw error;
    if (cacheKey && currentUserId) await offlineStorage.set(currentUserId, cacheKey, result);
    dataSync.notify({ entity: 'site_labor', action: 'update', payload: result });
    return { ...payload, ...result } as SiteLaborDailyRow;
  }

  if (errMsg.includes('shift_counts')) {
    const compatiblePayload = { ...payload };
    delete compatiblePayload.shift_counts;
    const { data: result, error } = await executeWrite(compatiblePayload);
    if (error) throw error;
    if (cacheKey && currentUserId) await offlineStorage.set(currentUserId, cacheKey, result);
    dataSync.notify({ entity: 'site_labor', action: 'update', payload: result });
    return result as SiteLaborDailyRow;
  }

  const isInsert = 'work_date' in payload && 'site_id' in payload && !('id' in payload);
  console.warn(
    `[siteLabor] Database missing extended worker columns, ${isInsert ? 'saving' : 'updating'} base columns:`,
    err?.message || err,
  );
  const basePayload = (
    'site_id' in payload && payload.site_id && 'work_date' in payload && payload.work_date
      ? toBaseInsert(payload as SiteLaborDailyInsert)
      : toBaseUpdate(payload as SiteLaborDailyUpdate)
  ) as T;
  const { data: baseResult, error: baseError } = await executeWrite(basePayload);
  if (baseError) throw baseError;
  dataSync.notify({ entity: 'site_labor', action: 'update', payload: baseResult });
  return { ...payload, ...baseResult } as SiteLaborDailyRow;
}

export async function upsertSiteLaborRemote(payload: SiteLaborDailyInsert) {
  return supabase
    .from('site_labor_daily')
    .upsert([payload], { onConflict: 'site_id,work_date' })
    .select()
    .single();
}

export async function updateSiteLaborRemote(id: string, payload: SiteLaborDailyUpdate) {
  return supabase.from('site_labor_daily').update(payload).eq('id', id).select().single();
}
