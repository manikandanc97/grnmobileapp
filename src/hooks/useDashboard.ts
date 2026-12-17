import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  getDashboardMetricsWithCache,
  getRecentActivity,
  DashboardMetrics,
  DashboardPeriod,
} from '@/services/dashboard';
import { offlineStorage } from '@/services/offlineStorage';
import { ActivityItem } from '@/types/dashboard';
import { dataSync } from '@/lib/dataSync';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from './useNetworkStatus';
import { parseAppError } from '@/lib/errorHandler';

export interface UseDashboardOptions {
  includeActivities?: boolean;
}

export function useDashboard(
  initialPeriod: DashboardPeriod = 'all',
  options?: UseDashboardOptions,
) {
  const includeActivities = options?.includeActivities ?? false;
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const [period, setPeriod] = useState<DashboardPeriod>(initialPeriod);
  const initialMem = userId
    ? offlineStorage.getMemory<DashboardMetrics>(userId, `dashboard_metrics_v2_${initialPeriod}`)
    : null;
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(initialMem?.data ?? null);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(!initialMem?.data);
  const [error, setError] = useState<string | null>(null);
  const [isCached, setIsCached] = useState(Boolean(initialMem?.data));
  const [lastUpdated, setLastUpdated] = useState<string | null>(initialMem?.cachedAt ?? null);

  const requestSeqRef = useRef(0);
  const activeUserIdRef = useRef(userId);
  const isMountedRef = useRef(true);
  const hasMetricsRef = useRef(Boolean(initialMem?.data));

  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  const fetchDashboardData = useCallback(
    async (isSilent = false, targetPeriod: DashboardPeriod = period, forceRefresh = false) => {
      const requestId = ++requestSeqRef.current;
      const requestUserId = userId;

      try {
        // Hydrate from account-scoped cache before network completes
        let showedCache = hasMetricsRef.current;
        if (!isSilent && !forceRefresh && requestUserId) {
          const cached = await offlineStorage.get<DashboardMetrics>(
            requestUserId,
            `dashboard_metrics_v2_${targetPeriod}`,
          );
          if (
            cached?.data &&
            Array.isArray(cached.data.statusCounts) &&
            typeof cached.data.totalBudget === 'number' &&
            isMountedRef.current &&
            requestId === requestSeqRef.current &&
            activeUserIdRef.current === requestUserId
          ) {
            setMetrics(cached.data);
            setIsCached(true);
            setLastUpdated(cached.cachedAt);
            setLoading(false);
            hasMetricsRef.current = true;
            showedCache = true;
          }
        }

        if (!isSilent && !showedCache && requestId === requestSeqRef.current) {
          setLoading(true);
        }
        if (requestId === requestSeqRef.current) {
          setError(null);
        }

        const [metricsRes, fetchedActivities] = await Promise.all([
          getDashboardMetricsWithCache(requestUserId, targetPeriod, forceRefresh),
          includeActivities ? getRecentActivity(requestUserId) : Promise.resolve([] as ActivityItem[]),
        ]);

        if (
          isMountedRef.current &&
          requestId === requestSeqRef.current &&
          activeUserIdRef.current === requestUserId
        ) {
          setMetrics(metricsRes.data);
          hasMetricsRef.current = true;
          setIsCached(metricsRes.isCached);
          setLastUpdated(metricsRes.cachedAt);
          if (includeActivities) {
            setActivities(fetchedActivities);
          }
          dataSync.markClean('dashboard');
        }
      } catch (err: unknown) {
        if (
          isMountedRef.current &&
          requestId === requestSeqRef.current &&
          activeUserIdRef.current === requestUserId
        ) {
          const parsed = parseAppError(err, 'Failed to fetch dashboard data');
          setError(parsed.message);
        }
      } finally {
        if (
          isMountedRef.current &&
          requestId === requestSeqRef.current &&
          activeUserIdRef.current === requestUserId
        ) {
          setLoading(false);
        }
      }
    },
    [userId, period, includeActivities]
  );

  useEffect(() => {
    isMountedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchDashboardData(false, period, false);
    return () => {
      isMountedRef.current = false;
    };
  }, [userId, period, fetchDashboardData]);

  useEffect(() => {
    const unsubscribe = dataSync.subscribe('dashboard', () => {
      fetchDashboardData(true, period, true);
    });
    return unsubscribe;
  }, [fetchDashboardData, period]);

  useFocusEffect(
    useCallback(() => {
      if (dataSync.isStale('dashboard')) {
        fetchDashboardData(true, period, true);
      }
    }, [fetchDashboardData, period])
  );

  const refetch = useCallback(
    () => fetchDashboardData(false, period, true),
    [fetchDashboardData, period],
  );

  return {
    period,
    setPeriod,
    metrics,
    activities,
    loading,
    error,
    isOffline,
    isCached,
    lastUpdated,
    refetch,
  };
}
