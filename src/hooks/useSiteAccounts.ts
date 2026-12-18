import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  deleteSiteAccountEntry,
  getSiteAccountLedger,
  type SiteAccountSummary,
  type UnifiedLedgerItem,
} from '@/services/siteAccounts';
import { deleteSiteLabor, getSiteLaborByDate } from '@/services/siteLabor';
import type { WeeklyLabourSettlementRow } from '@/types/database';
import {
  computeFilteredLedgerSummary,
  DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
  filterAccountsLedgerEntries,
  filterSiteAccountLedgerEntries,
  hasActiveSiteAccountFilters,
  paginateLedgerEntries,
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
  const [allEntries, setAllEntries] = useState<UnifiedLedgerItem[]>([]);
  const [summary, setSummary] = useState<SiteAccountSummary | null>(null);
  const [settlements, setSettlements] = useState<WeeklyLabourSettlementRow[]>([]);
  const [allocatedAdvanceIdList, setAllocatedAdvanceIdList] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCached, setIsCached] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [limitState, setLimitState] = useState<{ scopeKey: string; limit: number }>({
    scopeKey: siteId?.trim() ?? '',
    limit: pageSize,
  });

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

  const scopeKey = `${normalizedSiteId}|${debouncedQuery}|${transactionType}|${dateRange}|${customStartDate ?? ''}|${customEndDate ?? ''}`;
  const visibleLimit =
    limitState.scopeKey === scopeKey ? limitState.limit : pageSize;

  const runFetch = useCallback(
    async (options?: { forceRefresh?: boolean; isPullRefresh?: boolean }) => {
      if (!normalizedSiteId) {
        await Promise.resolve();
        if (mountedRef.current) {
          setAllEntries([]);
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
      if (options?.isPullRefresh) {
        setRefreshing(true);
      }

      try {
        const result = await getSiteAccountLedger({
          siteId: normalizedSiteId,
          userId: userId ?? undefined,
          forceRefresh: options?.forceRefresh,
        });

        if (!mountedRef.current || requestVersion !== requestVersionRef.current) {
          return;
        }

        setAllEntries(filterAccountsLedgerEntries(result.entries));
        setSummary(result.summary);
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
    [normalizedSiteId, userId],
  );

  useEffect(() => {
    let active = true;
    const requestVersion = ++requestVersionRef.current;

    if (!normalizedSiteId) {
      Promise.resolve().then(() => {
        if (!active || !mountedRef.current) return;
        setAllEntries([]);
        setSummary(null);
        setSettlements([]);
        setAllocatedAdvanceIdList([]);
        setLoading(false);
        setError(null);
      });
      return () => {
        active = false;
      };
    }

    getSiteAccountLedger({
      siteId: normalizedSiteId,
      userId: userId ?? undefined,
    })
      .then((result) => {
        if (!active || !mountedRef.current || requestVersion !== requestVersionRef.current) {
          return;
        }
        setAllEntries(filterAccountsLedgerEntries(result.entries));
        setSummary(result.summary);
        setSettlements(result.settlements);
        setAllocatedAdvanceIdList(result.allocatedAdvanceIds);
        setIsCached(result.isCached);
        setCachedAt(result.cachedAt);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active || !mountedRef.current || requestVersion !== requestVersionRef.current) {
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load site accounts.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [normalizedSiteId, userId]);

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
    () =>
      hasActiveSiteAccountFilters(activeFilters) || searchQuery.trim().length > 0,
    [activeFilters, searchQuery],
  );

  const filteredEntries = useMemo(
    () => filterSiteAccountLedgerEntries(allEntries, activeFilters),
    [allEntries, activeFilters],
  );

  const filteredSummary: FilteredLedgerSummary | null = useMemo(() => {
    if (!hasActiveSiteAccountFilters(activeFilters)) return null;
    return computeFilteredLedgerSummary(filteredEntries);
  }, [activeFilters, filteredEntries]);

  const paginated = useMemo(
    () => paginateLedgerEntries(filteredEntries, visibleLimit),
    [filteredEntries, visibleLimit],
  );

  const loadMore = useCallback(() => {
    if (!paginated.hasMore) return;
    setLimitState((prev) => {
      const base = prev.scopeKey === scopeKey ? prev.limit : pageSize;
      return { scopeKey, limit: base + pageSize };
    });
  }, [paginated.hasMore, scopeKey, pageSize]);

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
    entries: paginated.items,
    allEntries,
    filteredEntries,
    totalEntriesCount: paginated.totalCount,
    allEntriesCount: allEntries.length,
    hasMore: paginated.hasMore,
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
    deleteEntry,
  };
}
