import { supabase } from '@/lib/supabase';
import { createNotification } from './notifications';
import { offlineStorage } from './offlineStorage';
import { offlineQueue } from './offlineQueue';
import { networkStatus } from './networkStatus';
import { calculateRecordLaborCount } from '@/lib/laborShifts';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, invalidateRequestCache } from '@/lib/requestCache';
import { isDateLockedBySettlement } from '@/lib/weeklySalaryCalculations';
import type { WeeklyLabourSettlementRow } from '@/types/database';
import { resolveUserId } from '@/lib/supabaseHelpers';
import {
  SITE_LABOR_COLUMNS,
  getSiteLaborByDate,
  getSiteLaborHistory,
  getMostRecentSiteLabor,
  type SiteLaborDailyRow,
  type SiteLaborDailyInsert,
  type SiteLaborDailyUpdate,
  type SiteLaborHistoryOptions,
} from './siteLaborQueries';
import {
  getSiteWageRates,
  saveSiteWageRates,
  getSiteCustomWorks,
  saveSiteCustomWorks,
} from './siteLaborConfig';
import {
  executeLaborWriteWithLegacyFallback,
  upsertSiteLaborRemote,
  updateSiteLaborRemote,
} from './siteLaborCompatibility';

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

export {
  SITE_LABOR_COLUMNS,
  getSiteLaborByDate,
  getSiteLaborHistory,
  getMostRecentSiteLabor,
  getSiteWageRates,
  saveSiteWageRates,
  getSiteCustomWorks,
  saveSiteCustomWorks,
};
export type {
  SiteLaborDailyRow,
  SiteLaborDailyInsert,
  SiteLaborDailyUpdate,
  SiteLaborHistoryOptions,
};

function isNetworkError(err: any): boolean {
  return Boolean(
    err?.message?.includes('Network request failed') ||
      err?.message?.includes('Failed to fetch') ||
      err?.message?.includes('timeout'),
  );
}

async function reconcileLaborHistoryCache(
  currentUserId: string,
  siteId: string,
  row: SiteLaborDailyRow,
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
  bumpMutationEpoch(currentUserId, `weekly_salary_${siteId}`);
  invalidateRequestCache(`site_labor_history_${siteId}`, currentUserId);
  invalidateRequestCache(`weekly_salary_view_${currentUserId}_${siteId}_`, currentUserId);
}

async function assertDateNotSettled(
  userId: string,
  siteId?: string,
  workDate?: string,
): Promise<void> {
  if (!userId || !siteId || !workDate) return;
  const cached = await offlineStorage.get<WeeklyLabourSettlementRow[]>(
    userId,
    `weekly_settlements_${siteId}`,
  );
  const settlements = Array.isArray(cached?.data) ? cached.data : [];
  const locked = isDateLockedBySettlement(settlements, siteId, workDate);
  if (locked) {
    throw new Error(
      `Attendance for ${workDate} is locked because weekly salary (${locked.week_start} to ${locked.week_end}) has already been settled.`,
    );
  }
}

/**
 * Create labor summary for a site on a specific date with offline queue support
 */
export async function createSiteLabor(
  data: SiteLaborDailyInsert,
  userId?: string,
): Promise<SiteLaborDailyRow> {
  const currentUserId = await resolveUserId(userId || data.owner_id);
  await assertDateNotSettled(currentUserId, data.site_id, data.work_date);
  const insertData = { ...data, owner_id: currentUserId };

  const cacheKey = `labor_${insertData.site_id}_${insertData.work_date}`;
  const isConnected = networkStatus.getNetworkState().isConnected;
  if (currentUserId && !isConnected) {
    await offlineStorage.set(currentUserId, cacheKey, insertData);
    await reconcileLaborHistoryCache(
      currentUserId,
      insertData.site_id,
      insertData as SiteLaborDailyRow,
    );
  }

  if (!isConnected && currentUserId) {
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
    const { data: result, error } = await upsertSiteLaborRemote(insertData);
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
    return mergedResult;
  } catch (err: any) {
    if (isNetworkError(err) && currentUserId) {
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

    return executeLaborWriteWithLegacyFallback({
      err,
      payload: insertData,
      currentUserId,
      cacheKey,
      executeWrite: upsertSiteLaborRemote,
    });
  }
}

/**
 * Update labor summary for a site on a specific date
 */
export async function updateSiteLabor(
  id: string,
  data: SiteLaborDailyUpdate,
  userId?: string,
): Promise<SiteLaborDailyRow> {
  const currentUserId = await resolveUserId(userId || data.owner_id);
  await assertDateNotSettled(currentUserId, data.site_id, data.work_date);
  const isConnected = networkStatus.getNetworkState().isConnected;
  const cacheKey = data.site_id && data.work_date ? `labor_${data.site_id}_${data.work_date}` : null;
  const previous =
    cacheKey && currentUserId
      ? await offlineStorage.get<SiteLaborDailyRow>(currentUserId, cacheKey)
      : null;
  const localUpdate = { ...previous?.data, ...data, id };

  if (data.site_id && data.work_date && currentUserId && !isConnected) {
    await offlineStorage.set(currentUserId, `labor_${data.site_id}_${data.work_date}`, localUpdate);
    await reconcileLaborHistoryCache(
      currentUserId,
      data.site_id,
      localUpdate as SiteLaborDailyRow,
    );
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
    const { data: result, error } = await updateSiteLaborRemote(id, data);
    if (error) throw error;
    if (data.site_id && data.work_date && currentUserId) {
      await offlineStorage.set(currentUserId, `labor_${data.site_id}_${data.work_date}`, result);
      await reconcileLaborHistoryCache(currentUserId, data.site_id, {
        ...data,
        ...result,
      } as SiteLaborDailyRow);
    }
    dataSync.notify({ entity: 'site_labor', action: 'update', payload: result });
    return { ...data, ...result };
  } catch (err: any) {
    if (isNetworkError(err) && currentUserId) {
      if (data.site_id && data.work_date) {
        await offlineStorage.set(
          currentUserId,
          `labor_${data.site_id}_${data.work_date}`,
          localUpdate,
        );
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

    return executeLaborWriteWithLegacyFallback({
      err,
      payload: data,
      currentUserId,
      cacheKey,
      executeWrite: (compatPayload) => updateSiteLaborRemote(id, compatPayload),
    });
  }
}

/**
 * Delete a daily labor attendance record for a site on a specific date.
 * Enforces owner/site scoping and supports offline queue + cache reconciliation.
 */
export async function deleteSiteLabor(
  id: string,
  siteId: string,
  workDate: string,
  userId?: string,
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
    const cachedHistory = await offlineStorage.get<SiteLaborDailyRow[]>(
      currentUserId,
      historyCacheKey,
    );
    if (cachedHistory?.data) {
      const filtered = cachedHistory.data.filter(
        (row) => row.id !== id && row.work_date !== workDate,
      );
      await offlineStorage.set(currentUserId, historyCacheKey, filtered);
    }
    bumpMutationEpoch(currentUserId, `weekly_salary_${siteId}`);
    invalidateRequestCache(`site_labor_history_${siteId}`, currentUserId);
    invalidateRequestCache(`weekly_salary_view_${currentUserId}_${siteId}_`, currentUserId);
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
    dataSync.notify({
      entity: 'site_labor',
      action: 'delete',
      payload: { id, site_id: siteId, work_date: workDate } as any,
    });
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
    dataSync.notify({
      entity: 'site_labor',
      action: 'delete',
      payload: { id, site_id: siteId, work_date: workDate } as any,
    });
  } catch (err: any) {
    if (isNetworkError(err)) {
      await reconcileLocalCaches();
      await offlineQueue.enqueue({
        owner_id: currentUserId,
        entity_type: 'site_labor',
        entity_id: id,
        operation_type: 'delete',
        payload: { site_id: siteId, work_date: workDate },
      });
      dataSync.notify({
        entity: 'site_labor',
        action: 'delete',
        payload: { id, site_id: siteId, work_date: workDate } as any,
      });
      return;
    }
    throw err;
  }
}
