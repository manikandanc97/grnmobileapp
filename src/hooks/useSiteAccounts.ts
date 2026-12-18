import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  deleteSiteAccountEntry,
  fetchAllSiteAccountLedgerForExport,
  getSiteAccountLedgerPage,
  type SiteAccountLedgerCursor,
  type SiteAccountSummary,
  type UnifiedLedgerItem,
} from '@/services/siteAccounts';
import { deleteSiteLabor, getSiteLaborByDate } from '@/services/siteLabor';
import type { WeeklyLabourSettlementRow } from '@/types/database';
import {
  DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
  hasActiveSiteAccountFilters,
  type FilteredLedgerSummary,
  type LedgerDateRangeFilter,
  type LedgerTransactionTypeFilter,
  type SiteAccountLedgerFilters,
} from '@/lib/siteAccountsLedger';
import { dataSync } from '@/lib/dataSync';
import { useAuth } from '@/providers/AuthProvider';
import { toast } from '@/lib/toast';

export const ACCOUNTS_PAGE_SIZE = 25;

export function useSiteAccounts(siteId?: string, pageSize: number = ACCOUNTS_PAGE_SIZE) {
  const { userId } = useAuth();
  const [entries, setEntries] = useState<UnifiedLedgerItem[]>([]);
  const [nextCursor, setNextCursor] = useState<SiteAccountLedgerCursor | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [matchingCount, setMatchingCount] = useState(0);
  const [allEntriesCount, setAllEntriesCount] = useState(0);
  const [serverFilteredSummary, setServerFilteredSummary] = useState<FilteredLedgerSummary | null>(null);
  const [summary, setSummary] = useState<SiteAccountSummary | null>(null);
  const [settlements, setSettlements] = useState<WeeklyLabourSettlementRow[]>([]);
  const [allocatedAdvanceIdList, setAllocatedAdvanceIdList] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCached, setIsCached] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [transactionType, setTransactionType] = useState<LedgerTransactionTypeFilter>('all');
  const [dateRange, setDateRange] = useState<LedgerDateRangeFilter>('all');
  const [customStartDate, setCustomStartDate] = useState<string | null>(null);
  const [customEndDate, setCustomEndDate] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    const delay = trimmed ? 180 : 0;
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, delay);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const mountedRef = useRef(true);
  const requestVersionRef = useRef(0);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const normalizedSiteId = siteId?.trim() ?? '';
  const activeFilters: SiteAccountLedgerFilters = useMemo(
    () => ({
      query: debouncedQuery,
      transactionType,
      dateRange,
      customStartDate,
      customEndDate,
    }),
    [debouncedQuery, transactionType, dateRange, customStartDate, customEndDate],
  );

  const filtersAreActive = useMemo(
    () => hasActiveSiteAccountFilters(activeFilters),
    [activeFilters],
  );

  const runFetch = useCallback(
    async (options?: { forceRefresh?: boolean; isPullRefresh?: boolean }) => {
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
      if (options?.isPullRefresh) {
        setRefreshing(true);
      }

      try {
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
          forceRefresh: options?.forceRefresh,
        });

        if (!mountedRef.current || requestVersion !== requestVersionRef.current) {
          return;
        }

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

  const hasActiveFilters = useMemo(
    () => filtersAreActive || searchQuery.trim().length > 0,
    [filtersAreActive, searchQuery],
  );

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

  const fetchExportEntries = useCallback(
    async (scope: 'all' | 'filtered') => {
      if (!normalizedSiteId) {
        return { entries: [] as UnifiedLedgerItem[], summary: summary ?? null, totalCount: 0 };
      }
      if (scope === 'filtered') {
        return fetchAllSiteAccountLedgerForExport({
          siteId: normalizedSiteId,
          userId: userId ?? undefined,
          searchQuery: debouncedQuery,
          transactionType,
          dateRange,
          customStartDate,
          customEndDate,
        });
      }
      return fetchAllSiteAccountLedgerForExport({
        siteId: normalizedSiteId,
        userId: userId ?? undefined,
      });
    },
    [
      normalizedSiteId,
      userId,
      debouncedQuery,
      transactionType,
      dateRange,
      customStartDate,
      customEndDate,
      summary,
    ],
  );

  const applyFacetFilters = useCallback(
    (next: Pick<SiteAccountLedgerFilters, 'transactionType' | 'dateRange' | 'customStartDate' | 'customEndDate'>) => {
      setTransactionType(next.transactionType);
      setDateRange(next.dateRange);
      setCustomStartDate(next.customStartDate);
      setCustomEndDate(next.customEndDate);
    },
    [],
  );

  const resetFilters = useCallback(() => {
    setSearchQuery(DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS.query);
    setDebouncedQuery(DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS.query);
    setTransactionType(DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS.transactionType);
    setDateRange(DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS.dateRange);
    setCustomStartDate(DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS.customStartDate);
    setCustomEndDate(DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS.customEndDate);
  }, []);

  const refresh = useCallback(async () => {
    await runFetch({ forceRefresh: true, isPullRefresh: true });
  }, [runFetch]);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    await runFetch({ forceRefresh: true });
  }, [runFetch]);

  const deleteEntry = useCallback(
    async (item: UnifiedLedgerItem) => {
      if (item.source === 'site_labor_daily') {
        const record = await getSiteLaborByDate(
          item.siteId,
          item.date,
          userId ?? undefined,
        );
        if (!record) {
          throw new Error('Original daily attendance record could not be found.');
        }
        await deleteSiteLabor(
          record.id,
          item.siteId,
          record.work_date,
          userId ?? undefined,
        );
        toast.success(
          'Attendance Deleted',
          `Removed daily labour attendance for ${item.date}.`,
        );
        await runFetch({ forceRefresh: true });
        return;
      }

      await deleteSiteAccountEntry(item, userId ?? undefined);
      toast.success('Deleted', `"${item.description}" removed from accounts.`);
      await runFetch({ forceRefresh: true });
    },
    [userId, runFetch],
  );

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
