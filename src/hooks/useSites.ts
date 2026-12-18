import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { SiteItem } from '@/types/dashboard';
import { SiteRow } from '@/types/database';
import { getSitesWithCache, getSitesPage, transformSiteRow, SiteStatusFilter } from '@/services/sites';
import { offlineStorage } from '@/services/offlineStorage';
import { dataSync } from '@/lib/dataSync';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from './useNetworkStatus';
import { networkStatus } from '@/services/networkStatus';
import {
  computeMatchingSitesCount,
  matchesSiteFilterAndSearch,
} from '@/hooks/sites/siteFilterUtils';
import { useSiteDetails, type UseSiteDetailsResult } from '@/hooks/sites/useSiteDetails';

export { useSiteDetails };
export type { UseSiteDetailsResult };

export interface UseSitesResult {
  sites: SiteItem[];
  rawSites: SiteRow[];
  totalCount: number | null;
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
  refetch: (silent?: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
  loadMore: () => Promise<void>;
}

export interface UseSitesOptions {
  paginated?: boolean;
  pageSize?: number;
  statusFilter?: SiteStatusFilter;
  searchQuery?: string;
}

export function useSites(options?: UseSitesOptions): UseSitesResult {
  const paginated = options?.paginated ?? false;
  const pageSize = options?.pageSize ?? 20;
  const statusFilter = options?.statusFilter;
  const searchQuery = options?.searchQuery?.trim() || undefined;
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const initialMem = userId ? offlineStorage.getMemory<SiteRow[]>(userId, 'sites_list') : null;
  const [sites, setSites] = useState<SiteItem[]>(() =>
    initialMem?.data ? initialMem.data.map(transformSiteRow) : [],
  );
  const [rawSites, setRawSites] = useState<SiteRow[]>(initialMem?.data ?? []);
  const [totalCount, setTotalCount] = useState<number | null>(() =>
    initialMem?.data
      ? computeMatchingSitesCount(
          initialMem.data,
          statusFilter,
          searchQuery,
          initialMem.totalCount,
          Boolean(initialMem.isTruncated),
        )
      : null,
  );
  const [loading, setLoading] = useState<boolean>(!initialMem?.data);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isCached, setIsCached] = useState<boolean>(Boolean(initialMem?.data));
  const [isPartialCache, setIsPartialCache] = useState<boolean>(Boolean(initialMem?.isTruncated));
  const [lastUpdated, setLastUpdated] = useState<string | null>(initialMem?.cachedAt ?? null);

  const isFetchingRef = useRef(false);
  const isFetchingMoreRef = useRef(false);
  const requestIdRef = useRef(0);
  const nextCursorRef = useRef<{ createdAt: string; id: string } | null>(null);
  const isMountedRef = useRef(true);
  const hasSitesRef = useRef(Boolean(initialMem?.data));
  const rawSitesRef = useRef<SiteRow[]>(initialMem?.data ?? []);

  const loadData = useCallback(async (isRefresh = false, isSilent = false, forceRefresh = isRefresh) => {
    const myRequestId = ++requestIdRef.current;
    isFetchingRef.current = true;
    setLoadMoreError(null);

    if (isRefresh) {
      setRefreshing(true);
    } else if (!isSilent && !hasSitesRef.current) {
      if (userId) {
        const cached = await offlineStorage.get<SiteRow[]>(userId, 'sites_list');
        if (cached?.data && isMountedRef.current) {
          rawSitesRef.current = cached.data;
          setRawSites(cached.data);
          setSites(cached.data.map(transformSiteRow));
          setTotalCount(
            computeMatchingSitesCount(
              cached.data,
              statusFilter,
              searchQuery,
              cached.totalCount,
              Boolean(cached.isTruncated),
            ),
          );
          setIsCached(true);
          setLastUpdated(cached.cachedAt);
          setLoading(false);
          hasSitesRef.current = true;
        }
      }
      if (!hasSitesRef.current && isMountedRef.current) {
        setLoading(true);
      }
    }
    setError(null);

    try {
      if (paginated && networkStatus.getNetworkState().isConnected) {
        try {
          const page = await getSitesPage({ limit: pageSize, statusFilter, searchQuery, userId });
          if (isMountedRef.current && requestIdRef.current === myRequestId) {
            nextCursorRef.current = page.nextCursor;
            setHasMore(page.hasMore);
            rawSitesRef.current = page.items;
            setRawSites(page.items);
            setSites(page.items.map(transformSiteRow));
            setTotalCount(page.totalCount ?? page.items.length);
            hasSitesRef.current = true;
            setIsCached(false);
            setIsPartialCache(false);
            setLastUpdated(null);
            dataSync.markClean('sites');
            return;
          }
        } catch {
          // Fall through to full cache/offline fallback below
        }
      }

      const res = await getSitesWithCache(userId, forceRefresh);
      if (isMountedRef.current) {
        nextCursorRef.current = null;
        setHasMore(false);
        rawSitesRef.current = res.data;
        setRawSites(res.data);
        setSites(res.data.map(transformSiteRow));
        setTotalCount(
          computeMatchingSitesCount(
            res.data,
            statusFilter,
            searchQuery,
            res.totalCount,
            Boolean(res.isPartialCache),
          ),
        );
        hasSitesRef.current = true;
        setIsCached(res.isCached);
        setIsPartialCache(Boolean(res.isPartialCache));
        setLastUpdated(res.cachedAt);
        dataSync.markClean('sites');
      }
    } catch (err) {
      if (isMountedRef.current) {
        const message = err instanceof Error ? err.message : 'Unable to load sites.';
        setError(message);
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
      isFetchingRef.current = false;
    }
  }, [userId, paginated, pageSize, statusFilter, searchQuery]);

  useEffect(() => {
    isMountedRef.current = true;
    nextCursorRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHasMore(false);
    void loadData(false, false, false);
    return () => {
      isMountedRef.current = false;
    };
  }, [loadData]);

  useEffect(() => {
    const unsubscribe = dataSync.subscribe('sites', (event) => {
      if (event.action === 'create') {
        const newRow = event.payload;
        const prevRows = rawSitesRef.current;
        const exists = prevRows.some((s) => s.id === newRow.id);
        const nextRows = exists
          ? prevRows.map((s) => (s.id === newRow.id ? newRow : s))
          : [newRow, ...prevRows];
        rawSitesRef.current = nextRows;
        setRawSites(nextRows);
        setSites(nextRows.map(transformSiteRow));
        if (!exists && matchesSiteFilterAndSearch(newRow, statusFilter, searchQuery)) {
          setTotalCount((prev) => (prev !== null ? prev + 1 : null));
        }
      } else if (event.action === 'update') {
        const updatedRow = event.payload;
        const prevRows = rawSitesRef.current;
        const prevRow = prevRows.find((s) => s.id === updatedRow.id);
        const wasMatching = prevRow ? matchesSiteFilterAndSearch(prevRow, statusFilter, searchQuery) : false;
        const nowMatching = matchesSiteFilterAndSearch(updatedRow, statusFilter, searchQuery);
        const nextRows = prevRow
          ? prevRows.map((s) => (s.id === updatedRow.id ? updatedRow : s))
          : nowMatching
            ? [updatedRow, ...prevRows]
            : prevRows;
        rawSitesRef.current = nextRows;
        setRawSites(nextRows);
        setSites(nextRows.map(transformSiteRow));
        if (wasMatching !== nowMatching) {
          setTotalCount((prev) => (prev !== null ? Math.max(0, prev + (nowMatching ? 1 : -1)) : null));
        }
      } else if (event.action === 'delete') {
        const prevRows = rawSitesRef.current;
        const deletedRow = prevRows.find((s) => s.id === event.payload.id);
        const nextRows = prevRows.filter((s) => s.id !== event.payload.id);
        rawSitesRef.current = nextRows;
        setRawSites(nextRows);
        setSites(nextRows.map(transformSiteRow));
        const shouldDecrement = deletedRow
          ? matchesSiteFilterAndSearch(deletedRow, statusFilter, searchQuery)
          : (!statusFilter || statusFilter === 'All') && !searchQuery;
        if (shouldDecrement) {
          setTotalCount((prev) => (prev !== null ? Math.max(0, prev - 1) : null));
        }
      } else if (event.action === 'invalidate') {
        loadData(false, true);
      }
    });

    return unsubscribe;
  }, [loadData, statusFilter, searchQuery]);

  useFocusEffect(
    useCallback(() => {
      if (dataSync.isStale('sites')) {
        loadData(false, true);
      }
    }, [loadData]),
  );

  const onRefresh = useCallback(async () => {
    await loadData(true, false);
  }, [loadData]);

  const refetch = useCallback(
    async (silent?: boolean) => {
      const shouldBeSilent = silent ?? (sites.length > 0);
      await loadData(false, shouldBeSilent, true);
    },
    [loadData, sites.length],
  );

  const loadMore = useCallback(async () => {
    if (!paginated || !hasMore || isFetchingMoreRef.current || !nextCursorRef.current) return;
    if (!networkStatus.getNetworkState().isConnected) return;
    const myRequestId = requestIdRef.current;
    isFetchingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const page = await getSitesPage({
        cursorCreatedAt: nextCursorRef.current.createdAt,
        cursorId: nextCursorRef.current.id,
        limit: pageSize,
        statusFilter,
        searchQuery,
      });
      if (!isMountedRef.current || requestIdRef.current !== myRequestId) return;
      nextCursorRef.current = page.nextCursor;
      setHasMore(page.hasMore);
      const prevRows = rawSitesRef.current;
      const seen = new Set(prevRows.map((s) => s.id));
      const merged = [...prevRows, ...page.items.filter((s) => !seen.has(s.id))];
      rawSitesRef.current = merged;
      setRawSites(merged);
      setSites(merged.map(transformSiteRow));
    } catch (err) {
      if (isMountedRef.current && requestIdRef.current === myRequestId) {
        setLoadMoreError(err instanceof Error ? err.message : 'Failed to load more sites');
      }
    } finally {
      if (isMountedRef.current) {
        setLoadingMore(false);
      }
      isFetchingMoreRef.current = false;
    }
  }, [paginated, hasMore, pageSize, statusFilter, searchQuery]);

  return {
    sites,
    rawSites,
    totalCount,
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
