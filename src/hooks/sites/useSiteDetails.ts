import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { SiteItem } from '@/types/dashboard';
import { SiteRow } from '@/types/database';
import { getSiteById, transformSiteRow } from '@/services/sites';
import { offlineStorage } from '@/services/offlineStorage';
import { dataSync } from '@/lib/dataSync';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { networkStatus } from '@/services/networkStatus';

export interface UseSiteDetailsResult {
  site: SiteItem | null;
  rawSite: SiteRow | null;
  loading: boolean;
  error: string | null;
  isOffline: boolean;
  isCached: boolean;
  lastUpdated: string | null;
  refetch: (isSilent?: boolean) => Promise<void>;
}

export function useSiteDetails(
  id: string | undefined,
  options?: { enabled?: boolean },
): UseSiteDetailsResult {
  const enabled = options?.enabled ?? true;
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const initialMem = (() => {
    if (!enabled || !userId || !id) return null;
    const direct = offlineStorage.getMemory<SiteRow>(userId, `site_${id}`);
    if (direct?.data) return direct;
    const list = offlineStorage.getMemory<SiteRow[]>(userId, 'sites_list');
    const match = list?.data?.find((s) => s.id === id);
    return match ? { data: match, cachedAt: list!.cachedAt, ownerId: userId } : null;
  })();

  const [site, setSite] = useState<SiteItem | null>(() =>
    initialMem?.data ? transformSiteRow(initialMem.data) : null,
  );
  const [rawSite, setRawSite] = useState<SiteRow | null>(initialMem?.data ?? null);
  const [loading, setLoading] = useState<boolean>(Boolean(id) && !initialMem?.data);
  const [error, setError] = useState<string | null>(id ? null : 'Invalid site ID provided.');
  const [isCached, setIsCached] = useState<boolean>(Boolean(initialMem?.data));
  const [lastUpdated, setLastUpdated] = useState<string | null>(initialMem?.cachedAt ?? null);

  const isFetchingRef = useRef(false);
  const isMountedRef = useRef(true);
  const hasSiteRef = useRef(Boolean(initialMem?.data));

  const loadDetail = useCallback(async (targetId: string, isSilent = false, forceRefresh = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    if (!isSilent && !hasSiteRef.current) {
      setLoading(true);
    }
    setError(null);

    try {
      if (forceRefresh) {
        await networkStatus.refresh();
      }
      const data = await getSiteById(targetId, userId);
      if (isMountedRef.current) {
        if (!data) {
          setSite(null);
          setRawSite(null);
          hasSiteRef.current = false;
          setError('Site not found.');
        } else {
          setRawSite(data);
          setSite(transformSiteRow(data));
          hasSiteRef.current = true;
          setIsCached(!networkStatus.getNetworkState().isConnected);
          setLastUpdated(data.updated_at || data.created_at || null);
        }
      }
    } catch (err) {
      if (isMountedRef.current) {
        const message = err instanceof Error ? err.message : 'Unable to load site details.';
        setError(message);
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
      isFetchingRef.current = false;
    }
  }, [userId]);

  useEffect(() => {
    if (!enabled || !id) return;
    isMountedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadDetail(id);
    return () => {
      isMountedRef.current = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, enabled]);

  useEffect(() => {
    if (!enabled || !id) return;

    const unsubscribe = dataSync.subscribe('sites', (event) => {
      if (event.action === 'update' && event.payload.id === id) {
        setRawSite(event.payload);
        setSite(transformSiteRow(event.payload));
      } else if (event.action === 'delete' && event.payload.id === id) {
        setRawSite(null);
        setSite(null);
        setError('Site has been deleted.');
      } else if (event.action === 'invalidate') {
        loadDetail(id, true);
      }
    });

    return unsubscribe;
  }, [id, enabled, loadDetail]);

  useFocusEffect(
    useCallback(() => {
      if (enabled && id && dataSync.isStale('sites')) {
        loadDetail(id, true);
      }
    }, [enabled, id, loadDetail]),
  );

  const refetch = useCallback(
    async (silent?: boolean) => {
      if (!id) return;
      const shouldBeSilent = silent ?? (site !== null);
      await loadDetail(id, shouldBeSilent, true);
    },
    [id, loadDetail, site],
  );

  return {
    site,
    rawSite,
    loading: enabled ? loading : false,
    error,
    isOffline,
    isCached,
    lastUpdated,
    refetch,
  };
}
