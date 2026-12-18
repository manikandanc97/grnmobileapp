import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  getSiteAccountLedgerPage,
  getSiteAccountSummary,
  type SiteAccountLedgerCursor,
  type SiteAccountLedgerPageResult,
  type SiteAccountSummary,
  type UnifiedLedgerItem,
} from '@/services/siteAccounts';
import type { WeeklyLabourSettlementRow } from '@/types/database';
import type { FilteredLedgerSummary } from '@/lib/siteAccountsLedger';
import { dataSync } from '@/lib/dataSync';
import { peekShortTtl } from '@/lib/requestCache';
import { offlineStorage } from '@/services/offlineStorage';
import { useAuth } from '@/providers/AuthProvider';
import { toast } from '@/lib/toast';
import { useSiteAccountFilters } from '@/hooks/accounts/useSiteAccountFilters';
import { useSiteAccountActions } from '@/hooks/accounts/useSiteAccountActions';

export const ACCOUNTS_PAGE_SIZE = 25;

function peekCachedAccounts(
  userId: string | null | undefined,
  siteId: string,
  pageSize: number,
  summaryOnly: boolean,
  filtersAreActive: boolean,
): {
  summary: SiteAccountSummary | null;
  page: Partial<SiteAccountLedgerPageResult> | null;
  cachedAt: string | null;
} | null {
  if (!userId || !siteId) return null;

  const summaryTtl = peekShortTtl<SiteAccountSummary>(userId, `site_accounts_summary_${siteId}`);
  const summaryMem = offlineStorage.getMemory<SiteAccountSummary>(
    userId,
    `accounts_summary_${siteId}`,
  );
  const resolvedSummary =
    summaryTtl ?? (summaryMem?.ownerId === userId ? summaryMem.data : null) ?? null;

  let resolvedPage: Partial<SiteAccountLedgerPageResult> | null = null;
  if (!summaryOnly && !filtersAreActive) {
    const pageMem = offlineStorage.getMemory<Partial<SiteAccountLedgerPageResult>>(
      userId,
      `accounts_ledger_page1_${siteId}`,
    );
    if (pageMem?.ownerId === userId && Array.isArray(pageMem.data?.entries)) {
      resolvedPage = {
        ...pageMem.data,
        cachedAt: pageMem.cachedAt,
      };
    }
  }

  if (!resolvedSummary && !resolvedPage) return null;

  return {
    summary: resolvedPage?.summary ?? resolvedSummary,
    page: resolvedPage,
    cachedAt:
      resolvedPage?.cachedAt ??
      (summaryMem?.ownerId === userId ? summaryMem.cachedAt : null) ??
      null,
  };
}

export function useSiteAccounts(
  siteId?: string,
  pageSize: number = ACCOUNTS_PAGE_SIZE,
  options?: { summaryOnly?: boolean },
) {
  const summaryOnly = options?.summaryOnly ?? false;
  const { userId } = useAuth();
  const normalizedSiteId = siteId?.trim() ?? '';

  const initialCache = peekCachedAccounts(userId, normalizedSiteId, pageSize, summaryOnly, false);

  const [entries, setEntries] = useState<UnifiedLedgerItem[]>(
    () => initialCache?.page?.entries ?? [],
  );
  const [nextCursor, setNextCursor] = useState<SiteAccountLedgerCursor | null>(
    () => initialCache?.page?.nextCursor ?? null,
  );
  const [hasMore, setHasMore] = useState(() => Boolean(initialCache?.page?.hasMore));
  const [matchingCount, setMatchingCount] = useState(
    () => initialCache?.page?.matchingCount ?? 0,
  );
  const [allEntriesCount, setAllEntriesCount] = useState(
    () => initialCache?.page?.matchingCount ?? 0,
  );
  const [serverFilteredSummary, setServerFilteredSummary] = useState<FilteredLedgerSummary | null>(null);
  const [summary, setSummary] = useState<SiteAccountSummary | null>(
    () => initialCache?.summary ?? null,
  );
  const [settlements, setSettlements] = useState<WeeklyLabourSettlementRow[]>(
    () => initialCache?.page?.settlements ?? [],
  );
  const [allocatedAdvanceIdList, setAllocatedAdvanceIdList] = useState<string[]>(
    () => initialCache?.page?.allocatedAdvanceIds ?? [],
  );
  const [loading, setLoading] = useState(() => {
    if (!normalizedSiteId) return false;
    if (summaryOnly) return !initialCache?.summary;
    return !initialCache?.page && !initialCache?.summary;
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCached, setIsCached] = useState(() => Boolean(initialCache));
  const [cachedAt, setCachedAt] = useState<string | null>(() => initialCache?.cachedAt ?? null);

  const {
    searchQuery,
    setSearchQuery,
    debouncedQuery,
    transactionType,
    dateRange,
    customStartDate,
    customEndDate,
    activeFilters,
    filtersAreActive,
    hasActiveFilters,
    applyFacetFilters,
    resetFilters,
  } = useSiteAccountFilters();

  const mountedRef = useRef(true);
  const requestVersionRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const lastScopeRef = useRef(`${userId ?? ''}::${normalizedSiteId}`);
  const hasLoadedLedgerForSiteRef = useRef(Boolean(initialCache?.page));

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const runFetch = useCallback(
    async (fetchOptions?: { forceRefresh?: boolean; isPullRefresh?: boolean }) => {
      if (!normalizedSiteId) {
        await Promise.resolve();
        if (mountedRef.current) {
          setEntries([]);
          setNextCursor(null);
          setHasMore(false);
          setMatchingCount(0);
          setAllEntriesCount(0);
          setServerFilteredSummary(null);
          setSummary(null);
          setSettlements([]);
          setAllocatedAdvanceIdList([]);
          setLoading(false);
          setRefreshing(false);
          setError(null);
        }
        return;
      }

      const requestVersion = ++requestVersionRef.current;
      loadingMoreRef.current = false;
      setLoadingMore(false);
      const currentScope = `${userId ?? ''}::${normalizedSiteId}`;
      if (lastScopeRef.current !== currentScope) {
        lastScopeRef.current = currentScope;
        const cached = peekCachedAccounts(
          userId,
          normalizedSiteId,
          pageSize,
          summaryOnly,
          filtersAreActive,
        );
        hasLoadedLedgerForSiteRef.current = Boolean(cached?.page);
        setEntries(cached?.page?.entries ?? []);
        setNextCursor(cached?.page?.nextCursor ?? null);
        setHasMore(cached?.page?.hasMore ?? false);
        setMatchingCount(cached?.page?.matchingCount ?? 0);
        setAllEntriesCount(cached?.page?.matchingCount ?? 0);
        setServerFilteredSummary(null);
        setSummary(cached?.summary ?? null);
        setSettlements(cached?.page?.settlements ?? []);
        setAllocatedAdvanceIdList(cached?.page?.allocatedAdvanceIds ?? []);
        setIsCached(Boolean(cached));
        setCachedAt(cached?.cachedAt ?? null);
        setError(null);
        setLoading(summaryOnly ? !cached?.summary : !cached?.page && !cached?.summary);
      } else if (!summaryOnly && !hasLoadedLedgerForSiteRef.current && !fetchOptions?.isPullRefresh) {
        const cached = peekCachedAccounts(
          userId,
          normalizedSiteId,
          pageSize,
          false,
          filtersAreActive,
        );
        if (cached?.page) {
          hasLoadedLedgerForSiteRef.current = true;
          setEntries(cached.page.entries ?? []);
          setNextCursor(cached.page.nextCursor ?? null);
          setHasMore(Boolean(cached.page.hasMore));
          setMatchingCount(cached.page.matchingCount ?? 0);
          setAllEntriesCount(cached.page.matchingCount ?? 0);
          if (cached.summary) setSummary(cached.summary);
          setSettlements(cached.page.settlements ?? []);
          setAllocatedAdvanceIdList(cached.page.allocatedAdvanceIds ?? []);
          setIsCached(true);
          setCachedAt(cached.cachedAt);
          setLoading(false);
        } else {
          setLoading(true);
        }
      }
      if (fetchOptions?.isPullRefresh) {
        setRefreshing(true);
      }

      try {
        if (summaryOnly) {
          const result = await getSiteAccountSummary({
            siteId: normalizedSiteId,
            userId: userId ?? undefined,
            forceRefresh: fetchOptions?.forceRefresh,
          });

          if (!mountedRef.current || requestVersion !== requestVersionRef.current) {
            return;
          }

          setSummary(result.summary);
          setIsCached(result.isCached);
          setCachedAt(result.cachedAt);
          setError(null);
          return;
        }

        const result = await getSiteAccountLedgerPage({
          siteId: normalizedSiteId,
          userId: userId ?? undefined,
          searchQuery: debouncedQuery,
          transactionType,
          dateRange,
          customStartDate,
          customEndDate,
          cursor: null,
          limit: pageSize,
          includeSummary: true,
          forceRefresh: fetchOptions?.forceRefresh,
        });

        if (!mountedRef.current || requestVersion !== requestVersionRef.current) {
          return;
        }

        hasLoadedLedgerForSiteRef.current = true;
        setEntries(result.entries);
        setNextCursor(result.nextCursor);
        setHasMore(result.hasMore);
        setMatchingCount(result.matchingCount);
        if (!filtersAreActive) {
          setAllEntriesCount(result.matchingCount);
        }
        setServerFilteredSummary(filtersAreActive ? result.filteredSummary : null);
        if (result.summary) {
          setSummary(result.summary);
        }
        setSettlements(result.settlements);
        setAllocatedAdvanceIdList(result.allocatedAdvanceIds);
        setIsCached(result.isCached);
        setCachedAt(result.cachedAt);
        setError(null);
      } catch (err) {
        if (!mountedRef.current || requestVersion !== requestVersionRef.current) {
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Unable to load site accounts.';
        setError(message);
      } finally {
        if (mountedRef.current && requestVersion === requestVersionRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [
      normalizedSiteId,
      userId,
      summaryOnly,
      debouncedQuery,
      transactionType,
      dateRange,
      customStartDate,
      customEndDate,
      pageSize,
      filtersAreActive,
    ],
  );

  useEffect(() => {
    void Promise.resolve().then(() => {
      if (mountedRef.current) {
        void runFetch({ forceRefresh: false });
      }
    });
  }, [runFetch]);

  useEffect(() => {
    if (!normalizedSiteId) return;
    const handleSync = () => {
      void runFetch({ forceRefresh: false });
    };
    const unsubs = [
      dataSync.subscribe('expenses', handleSync),
      dataSync.subscribe('materials', handleSync),
      dataSync.subscribe('site_cash', handleSync),
      dataSync.subscribe('site_labor', handleSync),
    ];
    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [normalizedSiteId, runFetch]);

  const filteredSummary: FilteredLedgerSummary | null = useMemo(
    () => (filtersAreActive ? serverFilteredSummary : null),
    [filtersAreActive, serverFilteredSummary],
  );

  const loadMore = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMoreRef.current || !normalizedSiteId) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const requestVersion = requestVersionRef.current;

    try {
      const result = await getSiteAccountLedgerPage({
        siteId: normalizedSiteId,
        userId: userId ?? undefined,
        searchQuery: debouncedQuery,
        transactionType,
        dateRange,
        customStartDate,
        customEndDate,
        cursor: nextCursor,
        limit: pageSize,
        includeSummary: false,
      });

      if (!mountedRef.current || requestVersion !== requestVersionRef.current) {
        return;
      }

      setEntries((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const appended = result.entries.filter((item) => !seen.has(item.id));
        return [...prev, ...appended];
      });
      setNextCursor(result.nextCursor);
      setHasMore(result.hasMore);
      setMatchingCount(result.matchingCount);
      if (filtersAreActive) {
        setServerFilteredSummary(result.filteredSummary);
      }
    } catch (err) {
      if (mountedRef.current && requestVersion === requestVersionRef.current) {
        toast.error(
          'Load More Failed',
          err instanceof Error ? err.message : 'Unable to load more entries.',
        );
      }
    } finally {
      loadingMoreRef.current = false;
      if (mountedRef.current) {
        setLoadingMore(false);
      }
    }
  }, [
    hasMore,
    nextCursor,
    normalizedSiteId,
    userId,
    debouncedQuery,
    transactionType,
    dateRange,
    customStartDate,
    customEndDate,
    pageSize,
    filtersAreActive,
  ]);

  const refresh = useCallback(async () => {
    await runFetch({ forceRefresh: true, isPullRefresh: true });
  }, [runFetch]);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    await runFetch({ forceRefresh: true });
  }, [runFetch]);

  const { fetchExportEntries, deleteEntry } = useSiteAccountActions({
    normalizedSiteId,
    userId,
    summary,
    filters: activeFilters,
    runFetch,
  });

  const allocatedAdvanceIds = useMemo(
    () => new Set(allocatedAdvanceIdList),
    [allocatedAdvanceIdList],
  );

  return {
    entries,
    allEntries: entries,
    filteredEntries: entries,
    totalEntriesCount: matchingCount,
    allEntriesCount,
    hasMore,
    loadingMore,
    summary,
    settlements,
    allocatedAdvanceIds,
    filteredSummary,
    hasActiveFilters,
    searchQuery,
    filters: activeFilters,
    setSearchQuery,
    applyFacetFilters,
    resetFilters,
    loading,
    refreshing,
    error,
    isCached,
    cachedAt,
    refetch,
    refresh,
    loadMore,
    fetchExportEntries,
    deleteEntry,
  };
}
