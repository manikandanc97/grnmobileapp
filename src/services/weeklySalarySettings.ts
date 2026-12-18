import { supabase } from '@/lib/supabase';
import { SalaryWeekPreset, SiteSalarySettingRow } from '@/types/database';
import { getPresetWeekConfig, validateSalaryWeekConfig } from '@/lib/weeklySalaryCalculations';
import { bumpMutationEpoch, getWithShortTtl, invalidateRequestCache } from '@/lib/requestCache';
import { resolveUserId } from '@/lib/supabaseHelpers';
import { offlineStorage } from './offlineStorage';
import { offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';

const SALARY_SETTING_COLUMNS =
  'site_id, owner_id, week_preset, start_weekday, end_weekday, created_at, updated_at';

export function isNetworkError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || '');
  return (
    msg.includes('Network request failed') ||
    msg.includes('Failed to fetch') ||
    msg.includes('timeout')
  );
}

export function isMissingRelationError(err: unknown): boolean {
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

export function isMissingRpcError(err: unknown): boolean {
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

export async function getSiteSalarySetting(
  siteId: string,
  userId?: string,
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

  return getWithShortTtl(currentUserId, cacheKey, 10_000, async () => {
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
  userId?: string,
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

  const enqueueAndCacheOffline = async () => {
    await offlineQueue.enqueue({
      owner_id: currentUserId,
      entity_type: 'site_salary_settings',
      entity_id: siteId,
      operation_type: 'update',
      payload,
      parent_id: siteId,
    });
    await offlineStorage.set(currentUserId, cacheKey, optimisticRow);
    bumpMutationEpoch(currentUserId, `weekly_salary_${siteId}`);
    invalidateRequestCache(`salary_setting_${siteId}`, currentUserId);
    invalidateRequestCache(`weekly_salary_view_${currentUserId}_${siteId}_`, currentUserId);
    return optimisticRow;
  };

  const isConnected = networkStatus.getNetworkState().isConnected;
  if (!isConnected && currentUserId) {
    return enqueueAndCacheOffline();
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
          bumpMutationEpoch(currentUserId, `weekly_salary_${siteId}`);
          invalidateRequestCache(`salary_setting_${siteId}`, currentUserId);
          invalidateRequestCache(`weekly_salary_view_${currentUserId}_${siteId}_`, currentUserId);
        }
        return optimisticRow;
      }
      throw error;
    }

    const saved = data as SiteSalarySettingRow;
    if (currentUserId) {
      await offlineStorage.set(currentUserId, cacheKey, saved);
      bumpMutationEpoch(currentUserId, `weekly_salary_${siteId}`);
      invalidateRequestCache(`salary_setting_${siteId}`, currentUserId);
      invalidateRequestCache(`weekly_salary_view_${currentUserId}_${siteId}_`, currentUserId);
    }
    return saved;
  } catch (err) {
    if (isNetworkError(err) && currentUserId) {
      return enqueueAndCacheOffline();
    }
    throw err;
  }
}
