import { offlineStorage } from './offlineStorage';
import { networkStatus } from './networkStatus';
import {
  WORKER_ROLES,
  getRecordRoleRawRate,
  CustomWorkPreset,
  mergeCustomWorkPresets,
} from '@/lib/laborShifts';
import { dataSync } from '@/lib/dataSync';
import { dedupeInFlight, invalidateRequestCache } from '@/lib/requestCache';
import { resolveUserId } from '@/lib/supabaseHelpers';
import { getMostRecentSiteLabor } from './siteLaborQueries';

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
      const recent = await dedupeInFlight(currentUserId, cacheKey, () =>
        getMostRecentSiteLabor(siteId),
      );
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
  userId?: string,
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
 * Get reusable custom work presets for a specific site (owner- and site-isolated, offline-capable).
 */
export async function getSiteCustomWorks(
  siteId: string,
  userId?: string,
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
  userId?: string,
): Promise<CustomWorkPreset[]> {
  const currentUserId = await resolveUserId(userId);
  const merged = mergeCustomWorkPresets(presets);
  if (!currentUserId || !siteId) return merged;
  const cacheKey = `custom_labor_works_${siteId}`;
  await offlineStorage.set(currentUserId, cacheKey, merged);
  return merged;
}
