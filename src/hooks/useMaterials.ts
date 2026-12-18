import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { MaterialItem } from '@/types/dashboard';
import { getMaterialsWithCache, getMaterialsPage, transformMaterialRow } from '@/services/materials';
import { offlineStorage } from '@/services/offlineStorage';
import { networkStatus } from '@/services/networkStatus';
import { dataSync } from '@/lib/dataSync';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from './useNetworkStatus';
import {
  useMaterialDetails,
  type UseMaterialDetailsResult,
} from '@/hooks/materials/useMaterialDetails';

export { useMaterialDetails };
export type { UseMaterialDetailsResult };

export interface UseMaterialsResult {
  materials: MaterialItem[];
  loading: boolean;
  loadingMore: boolean;
  loadMoreError: string | null;
  hasMore: boolean;
  refreshing: boolean;
  error: string | null;
  isOffline: boolean;
  isCached: boolean;
  isPartialCache: boolean;
  lastUpdated: string | null;
  refetch: (isSilent?: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
  loadMore: () => Promise<void>;
}

export interface UseMaterialsOptions {
  enabled?: boolean;
  paginated?: boolean;
  pageSize?: number;
  category?: string;
  searchQuery?: string;
}

export function useMaterials(siteId?: string, options?: UseMaterialsOptions): UseMaterialsResult {
  const enabled = options?.enabled ?? true;
  const paginated = options?.paginated ?? false;
  const pageSize = options?.pageSize ?? 20;
  const category = options?.category && options.category !== 'All' ? options.category : undefined;
  const searchQuery = options?.searchQuery?.trim() || undefined;
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isCached, setIsCached] = useState<boolean>(false);
  const [isPartialCache, setIsPartialCache] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const requestIdRef = useRef(0);
  const activeSiteIdRef = useRef<string | undefined>(siteId);
  const nextCursorRef = useRef<{ createdAt: string; id: string } | null>(null);
  const isFetchingMoreRef = useRef(false);
  const isMountedRef = useRef(true);

  const loadData = useCallback(
    async (isRefresh = false, isSilent = false, forceRefresh = isRefresh) => {
      if (!enabled) {
        if (isMountedRef.current) {
          setMaterials([]);
          setError(null);
          setLoading(false);
          setRefreshing(false);
        }
        return;
      }

      const myRequestId = ++requestIdRef.current;
      const targetSiteId = siteId;
      setLoadMoreError(null);

      if (isRefresh) {
        setRefreshing(true);
      } else if (!isSilent) {
        let showedCache = false;
        const hasActiveServerFilter = paginated && Boolean(category || searchQuery) && networkStatus.getNetworkState().isConnected;
        if (userId && !hasActiveServerFilter) {
          const cached = await offlineStorage.get<any[]>(userId, `materials_${targetSiteId || 'all'}`);
          if (
            cached?.data &&
            isMountedRef.current &&
            requestIdRef.current === myRequestId &&
            activeSiteIdRef.current === targetSiteId
          ) {
            setMaterials(cached.data.map(transformMaterialRow));
            setIsCached(true);
            setLastUpdated(cached.cachedAt);
            setLoading(false);
            showedCache = true;
          }
        }
        if (!showedCache && isMountedRef.current && requestIdRef.current === myRequestId) {
          setLoading(true);
        }
      }
      setError(null);

      try {
        if (paginated && networkStatus.getNetworkState().isConnected) {
          try {
            const page = await getMaterialsPage({
              siteId: targetSiteId,
              category,
              searchQuery,
              limit: pageSize,
            });
            if (
              !isMountedRef.current ||
              requestIdRef.current !== myRequestId ||
              activeSiteIdRef.current !== targetSiteId
            ) {
              return;
            }
            nextCursorRef.current = page.nextCursor;
            setHasMore(page.hasMore);
            setMaterials(page.items);
            setIsCached(false);
            setIsPartialCache(false);
            setLastUpdated(null);
            dataSync.markClean('materials');
            return;
          } catch {
            // Fall through to cache-aware getMaterialsWithCache
          }
        }

        const res = await getMaterialsWithCache(targetSiteId, userId, forceRefresh);
        if (
          !isMountedRef.current ||
          requestIdRef.current !== myRequestId ||
          activeSiteIdRef.current !== targetSiteId
        ) {
          return;
        }
        nextCursorRef.current = null;
        setHasMore(false);
        setMaterials(res.data);
        setIsCached(res.isCached);
        setIsPartialCache(Boolean(res.isPartialCache));
        setLastUpdated(res.cachedAt);
        dataSync.markClean('materials');
      } catch (err) {
        if (
          isMountedRef.current &&
          requestIdRef.current === myRequestId &&
          activeSiteIdRef.current === targetSiteId
        ) {
          const message = err instanceof Error ? err.message : 'Unable to load materials.';
          setError(message);
        }
      } finally {
        if (
          isMountedRef.current &&
          requestIdRef.current === myRequestId &&
          activeSiteIdRef.current === targetSiteId
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [siteId, userId, enabled, paginated, pageSize, category, searchQuery],
  );

  useEffect(() => {
    isMountedRef.current = true;
    activeSiteIdRef.current = siteId;
    requestIdRef.current += 1;

    if (!enabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMaterials([]);
      setError(null);
      setIsCached(false);
      setLastUpdated(null);
      setLoading(false);
      setRefreshing(false);
      return () => {
        isMountedRef.current = false;
      };
    }

    setMaterials([]);
    void loadData();
    return () => {
      isMountedRef.current = false;
    };
  }, [siteId, userId, enabled, loadData]);

  useEffect(() => {
    const unsubscribe = dataSync.subscribe('materials', (event) => {
      if (event.action === 'create') {
        const newMaterial = event.payload;
        if (!siteId || newMaterial.siteId === siteId) {
          setMaterials((prev) => {
            const exists = prev.some((m) => m.id === newMaterial.id);
            if (exists) {
              return prev.map((m) => (m.id === newMaterial.id ? newMaterial : m));
            }
            return [newMaterial, ...prev];
          });
        }
      } else if (event.action === 'update') {
        const updated = event.payload;
        if (!siteId || updated.siteId === siteId) {
          setMaterials((prev) =>
            prev.map((m) => (m.id === updated.id ? updated : m)),
          );
        } else {
          setMaterials((prev) => prev.filter((m) => m.id !== updated.id));
        }
      } else if (event.action === 'delete') {
        setMaterials((prev) => prev.filter((m) => m.id !== event.payload.id));
      } else if (event.action === 'invalidate') {
        loadData(false, true);
      }
    });

    return unsubscribe;
  }, [siteId, loadData]);

  useFocusEffect(
    useCallback(() => {
      if (dataSync.isStale('materials')) {
        loadData(false, true);
      }
    }, [loadData]),
  );

  const onRefresh = useCallback(async () => {
    await loadData(true, false);
  }, [loadData]);

  const refetch = useCallback(
    async (isSilent?: boolean) => {
      const silent = isSilent ?? (materials.length > 0);
      await loadData(false, silent, true);
    },
    [loadData, materials.length],
  );

  const loadMore = useCallback(async () => {
    if (!enabled || !paginated || !hasMore || isFetchingMoreRef.current || !nextCursorRef.current) return;
    if (!networkStatus.getNetworkState().isConnected) return;
    const myRequestId = requestIdRef.current;
    const targetSiteId = siteId;
    isFetchingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const page = await getMaterialsPage({
        siteId: targetSiteId,
        category,
        searchQuery,
        cursorCreatedAt: nextCursorRef.current.createdAt,
        cursorId: nextCursorRef.current.id,
        limit: pageSize,
      });
      if (!isMountedRef.current || activeSiteIdRef.current !== targetSiteId || requestIdRef.current !== myRequestId) return;
      nextCursorRef.current = page.nextCursor;
      setHasMore(page.hasMore);
      setMaterials((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...page.items.filter((m) => !seen.has(m.id))];
      });
    } catch (err) {
      if (isMountedRef.current && requestIdRef.current === myRequestId) {
        setLoadMoreError(err instanceof Error ? err.message : 'Failed to load more purchases');
      }
    } finally {
      if (isMountedRef.current) {
        setLoadingMore(false);
      }
      isFetchingMoreRef.current = false;
    }
  }, [enabled, paginated, hasMore, siteId, pageSize, category, searchQuery]);

  return {
    materials,
    loading,
    loadingMore,
    loadMoreError,
    hasMore,
    refreshing,
    error,
    isOffline,
    isCached,
    isPartialCache,
    lastUpdated,
    refetch,
    onRefresh,
    loadMore,
  };
}
