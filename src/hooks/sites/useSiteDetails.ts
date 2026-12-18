import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { SiteItem } from '@/types/dashboard';
import { SiteRow } from '@/types/database';
import { getSiteById, transformSiteRow } from '@/services/sites';
import { offlineStorage } from '@/services/offlineStorage';
import { peekShortTtl } from '@/lib/requestCache';
import type { SitesFetchResult } from '@/services/siteTransformers';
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

function hasRequiredSiteFields(row: SiteRow | null | undefined): row is SiteRow {
  return Boolean(
    row &&
      typeof row.id === 'string' &&
      row.id.trim().length > 0 &&
      typeof row.name === 'string' &&
      row.name.trim().length > 0 &&
      typeof row.status === 'string' &&
      row.status.trim().length > 0 &&
      typeof row.created_at === 'string' &&
      row.created_at.length > 0 &&
      !row.deleted_at,
  );
}

function resolveSiteFromMemoryCache(
  userId: string | null | undefined,
  id: string | undefined,
): { data: SiteRow; cachedAt: string | null; fromList: boolean } | null {
  if (!userId || !id) return null;

  const direct = offlineStorage.getMemory<SiteRow>(userId, `site_${id}`);
  if (
    direct?.ownerId === userId &&
    hasRequiredSiteFields(direct.data) &&
    direct.data.id === id &&
    direct.data.owner_id === userId
  ) {
    return { data: direct.data, cachedAt: direct.cachedAt, fromList: false };
  }

  const listTtl = peekShortTtl<SitesFetchResult>(userId, 'sites_list');
  const ttlMatch = listTtl?.data?.find((s) => s.id === id);
  if (hasRequiredSiteFields(ttlMatch) && ttlMatch.owner_id === userId) {
    return { data: ttlMatch, cachedAt: listTtl?.cachedAt ?? null, fromList: true };
  }

  const listMem = offlineStorage.getMemory<SiteRow[]>(userId, 'sites_list');
  if (listMem?.ownerId === userId && Array.isArray(listMem.data)) {
    const match = listMem.data.find((s) => s.id === id);
    if (hasRequiredSiteFields(match) && match.owner_id === userId) {
      return { data: match, cachedAt: listMem.cachedAt, fromList: true };
    }
  }

  return null;
}

export function useSiteDetails(
  id: string | undefined,
  options?: { enabled?: boolean },
): UseSiteDetailsResult {
  const enabled = options?.enabled ?? true;
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const initialMem = enabled ? resolveSiteFromMemoryCache(userId, id) : null;

  const [site, setSite] = useState<SiteItem | null>(() =>
    initialMem?.data ? transformSiteRow(initialMem.data) : null,
  );
  const [rawSite, setRawSite] = useState<SiteRow | null>(initialMem?.data ?? null);
  const [loading, setLoading] = useState<boolean>(Boolean(id) && !initialMem?.data);
  const [error, setError] = useState<string | null>(id ? null : 'Invalid site ID provided.');
  const [isCached, setIsCached] = useState<boolean>(Boolean(initialMem?.data));
  const [lastUpdated, setLastUpdated] = useState<string | null>(initialMem?.cachedAt ?? null);

  const requestVersionRef = useRef(0);
  const activeIdRef = useRef(id);
  const activeScopeRef = useRef(`${userId ?? ''}::${id ?? ''}`);
  const isMountedRef = useRef(true);
  const hasSiteRef = useRef(Boolean(initialMem?.data));

  const loadDetail = useCallback(async (targetId: string, isSilent = false, forceRefresh = false) => {
    const requestVersion = ++requestVersionRef.current;

    if (!isSilent && !hasSiteRef.current) {
      setLoading(true);
    }
    setError(null);

    try {
      if (forceRefresh) {
        await networkStatus.refresh();
      }
      const data = await getSiteById(targetId, userId, forceRefresh);
      if (
        isMountedRef.current &&
        requestVersion === requestVersionRef.current &&
        activeIdRef.current === targetId
      ) {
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
      if (
        isMountedRef.current &&
        requestVersion === requestVersionRef.current &&
        activeIdRef.current === targetId
      ) {
        const message = err instanceof Error ? err.message : 'Unable to load site details.';
        setError(message);
      }
    } finally {
      if (
        isMountedRef.current &&
        requestVersion === requestVersionRef.current &&
        activeIdRef.current === targetId
      ) {
        setLoading(false);
      }
    }
  }, [userId]);

  useEffect(() => {
    if (!enabled || !id) return;
    isMountedRef.current = true;
    const nextScope = `${userId ?? ''}::${id}`;
    if (activeIdRef.current !== id || activeScopeRef.current !== nextScope) {
      activeIdRef.current = id;
      activeScopeRef.current = nextScope;
      const mem = resolveSiteFromMemoryCache(userId, id);
      setRawSite(mem?.data ?? null);
      setSite(mem?.data ? transformSiteRow(mem.data) : null);
      hasSiteRef.current = Boolean(mem?.data);
      setIsCached(Boolean(mem?.data));
      setLastUpdated(mem?.cachedAt ?? null);
      setLoading(!mem?.data);
      setError(null);
    }
    loadDetail(id, hasSiteRef.current);
    return () => {
      isMountedRef.current = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, userId, enabled]);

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
