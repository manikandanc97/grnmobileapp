import { useState, useEffect, useCallback, useRef } from 'react';
import { 
  getSiteLaborByDate, 
  getSiteLaborHistory,
  createSiteLabor, 
  updateSiteLabor, 
  deleteSiteLabor,
  getSiteWageRates,
  SiteLaborDailyRow, 
  SiteLaborDailyInsert, 
  SiteLaborDailyUpdate 
} from '@/services/siteLabor';
import { dataSync } from '@/lib/dataSync';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from './useNetworkStatus';
import { networkStatus } from '@/services/networkStatus';
import { parseAppError } from '@/lib/errorHandler';
import { getTodayLocalDateStr } from '@/lib/dateUtils';

export interface UseSiteLaborOptions {
  enabled?: boolean;
}

export function useSiteLabor(
  siteId: string | undefined,
  initialDateStr?: string,
  options?: UseSiteLaborOptions,
) {
  const enabled = options?.enabled ?? true;
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const [selectedDate, setSelectedDate] = useState(initialDateStr || getTodayLocalDateStr());
  const [labor, setLabor] = useState<SiteLaborDailyRow | null>(null);
  const [history, setHistory] = useState<SiteLaborDailyRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [isCached, setIsCached] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const requestVersion = useRef(0);
  const historyRequestVersion = useRef(0);
  const activeSiteIdRef = useRef(siteId);
  const loadedScope = useRef('');

  useEffect(() => {
    if (activeSiteIdRef.current !== siteId) {
      activeSiteIdRef.current = siteId;
      setLabor(null);
      setHistory([]);
      setError(null);
      setIsCached(false);
      setLastUpdated(null);
      loadedScope.current = '';
    }
  }, [siteId]);

  const fetchLabor = useCallback(async (forceRefresh = false) => {
    const version = ++requestVersion.current;
    const scope = `${userId}:${siteId}:${selectedDate}`;
    if (loadedScope.current !== scope) {
      loadedScope.current = scope;
      setLabor(null);
      setError(null);
      setIsCached(false);
      setLastUpdated(null);
    }
    if (!siteId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      if (forceRefresh) {
        await networkStatus.refresh();
      }
      const data = await getSiteLaborByDate(siteId, selectedDate, userId);
      if (version !== requestVersion.current) return;
      const connected = networkStatus.getNetworkState().isConnected;
      if (connected) {
        networkStatus.confirmSupabaseReachable?.();
      }
      setLabor(data);
      setIsCached(!connected && Boolean(data));
      setLastUpdated(data?.updated_at || null);
      setError(null);
    } catch (err: any) {
      if (version !== requestVersion.current) return;
      const parsed = parseAppError(err, 'Failed to fetch site labor');
      setError(new Error(parsed.message));
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [siteId, selectedDate, userId]);

  const fetchHistory = useCallback(async () => {
    const version = ++historyRequestVersion.current;
    const targetSiteId = siteId;
    if (!targetSiteId) {
      setHistory([]);
      setHistoryLoading(false);
      return;
    }
    setHistoryLoading(true);
    try {
      const rows = await getSiteLaborHistory(targetSiteId, undefined, undefined, userId, { limit: 60 });
      if (version === historyRequestVersion.current && activeSiteIdRef.current === targetSiteId) {
        setHistory(rows);
      }
    } catch {
      // Keep existing history on transient error
    } finally {
      if (version === historyRequestVersion.current && activeSiteIdRef.current === targetSiteId) {
        setHistoryLoading(false);
      }
    }
  }, [siteId, userId]);

  useEffect(() => {
    if (!enabled) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchLabor();
    return () => { requestVersion.current += 1; };
  }, [enabled, fetchLabor]);

  useEffect(() => {
    if (!enabled) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchHistory();
  }, [enabled, fetchHistory]);

  useEffect(() => {
    if (!siteId || !enabled) return;
    const unsub = dataSync.subscribe('site_labor', () => {
      fetchLabor();
      fetchHistory();
    });
    return unsub;
  }, [siteId, enabled, fetchLabor, fetchHistory]);

  const addLabor = useCallback(async (data: Omit<SiteLaborDailyInsert, 'site_id' | 'work_date'>) => {
    if (!siteId) throw new Error('Site ID is required');
    try {
      const newLabor = await createSiteLabor({
        ...data,
        site_id: siteId,
        work_date: selectedDate
      }, userId);
      setLabor(newLabor);
      dataSync.invalidate('site_labor');
      dataSync.invalidate('site_budget');
      return newLabor;
    } catch (err: any) {
      throw err instanceof Error ? err : new Error(err?.message || 'Failed to create site labor');
    }
  }, [siteId, selectedDate, userId]);

  const editLabor = useCallback(async (id: string, data: SiteLaborDailyUpdate) => {
    if (!siteId) throw new Error('Site ID is required');
    try {
      const updatedLabor = await updateSiteLabor(id, {
        ...data,
        site_id: siteId,
        work_date: selectedDate,
      }, userId);
      setLabor(updatedLabor);
      dataSync.invalidate('site_labor');
      dataSync.invalidate('site_budget');
      return updatedLabor;
    } catch (err: any) {
      throw err instanceof Error ? err : new Error(err?.message || 'Failed to update site labor');
    }
  }, [siteId, selectedDate, userId]);

  const deleteLabor = useCallback(async (id: string, workDate: string) => {
    if (!siteId) throw new Error('Site ID is required');
    try {
      await deleteSiteLabor(id, siteId, workDate, userId);
      if (workDate === selectedDate) {
        setLabor(null);
      }
      setHistory((prev) => prev.filter((row) => row.id !== id && row.work_date !== workDate));
      dataSync.invalidate('site_labor');
      dataSync.invalidate('site_budget');
    } catch (err: any) {
      throw err instanceof Error ? err : new Error(err?.message || 'Failed to delete site labor');
    }
  }, [siteId, selectedDate, userId]);

  const getRecentRates = useCallback(async () => {
    if (!siteId) return null;
    return await getSiteWageRates(siteId, userId);
  }, [siteId, userId]);

  const refetch = useCallback(async () => {
    await Promise.all([fetchLabor(true), fetchHistory()]);
  }, [fetchLabor, fetchHistory]);

  return { 
    selectedDate, 
    setSelectedDate,
    labor, 
    history,
    historyLoading,
    loading, 
    error, 
    isOffline,
    isCached,
    lastUpdated,
    refetch, 
    refetchHistory: fetchHistory,
    addLabor, 
    editLabor,
    deleteLabor,
    getRecentRates
  };
}
