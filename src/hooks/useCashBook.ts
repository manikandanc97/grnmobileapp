import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  CashTransactionRow,
  CashBookSummary,
  CashBookPeriodSummary,
  TransactionType,
  getCashTransactionsWithCache,
  getCashTransactionsPage,
  getCashBookSummaryWithCache,
  getCashBookPeriodSummary,
  computeCashBookSummaryFromRows,
  computeRunningBalance,
} from '@/services/cashBook';
import { dataSync } from '@/lib/dataSync';
import { networkStatus } from '@/services/networkStatus';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from './useNetworkStatus';

export type CashTransactionWithBalance = CashTransactionRow & { runningBalance: number };

export interface UseCashBookResult {
  transactions: CashTransactionWithBalance[];
  summary: CashBookSummary | null;
  periodSummary: CashBookPeriodSummary | null;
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

export interface CashBookFilters {
  fromDate?: string;
  toDate?: string;
  searchQuery?: string;
  transactionType?: TransactionType;
}

export interface UseCashBookOptions {
  paginated?: boolean;
  pageSize?: number;
}

/**
 * Hook for fetching and subscribing to a site's cash book transactions.
 * Computes running balance and period summaries.
 */
export function useCashBook(
  siteId: string | undefined,
  filters?: CashBookFilters,
  options?: UseCashBookOptions,
): UseCashBookResult {
  const paginated = options?.paginated ?? false;
  const pageSize = options?.pageSize ?? 20;
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const [transactions, setTransactions] = useState<CashTransactionWithBalance[]>([]);
  const [summary, setSummary] = useState<CashBookSummary | null>(null);
  const [periodSummary, setPeriodSummary] = useState<CashBookPeriodSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCached, setIsCached] = useState(false);
  const [isPartialCache, setIsPartialCache] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const requestIdRef = useRef(0);
  const activeSiteIdRef = useRef<string | undefined>(siteId);
  const nextCursorRef = useRef<{ transactionDate: string; createdAt: string; id: string } | null>(null);
  const openingBalanceRef = useRef<number>(0);
  const isFetchingMoreRef = useRef(false);
  const isMountedRef = useRef(true);

  const loadData = useCallback(
    async (isRefresh = false, isSilent = false, forceRefresh = isRefresh) => {
      if (!siteId) {
        if (isMountedRef.current) {
          setTransactions([]);
          setSummary(null);
          setPeriodSummary(null);
          setLoading(false);
          setRefreshing(false);
        }
        return;
      }
      const myRequestId = ++requestIdRef.current;
      const targetSiteId = siteId;

      if (isRefresh) {
        setRefreshing(true);
      } else if (!isSilent) {
        setLoading(true);
      }
      setError(null);

      try {
        const fromDate = filters?.fromDate;
        const toDate = filters?.toDate;
        const hasFilters = Boolean(
          fromDate || toDate || filters?.searchQuery?.trim() || filters?.transactionType
        );

        if (paginated && networkStatus.getNetworkState().isConnected) {
          setLoadMoreError(null);
          try {
            const [page, summaryRes, rawPeriod] = await Promise.all([
              getCashTransactionsPage({
                siteId: targetSiteId,
                userId,
                fromDate,
                toDate,
                transactionType: filters?.transactionType,
                searchQuery: filters?.searchQuery?.trim() || undefined,
                limit: pageSize,
              }),
              getCashBookSummaryWithCache(targetSiteId, userId, forceRefresh),
              fromDate && toDate
                ? getCashBookPeriodSummary(targetSiteId, fromDate, toDate).catch(() => null)
                : Promise.resolve(null),
            ]);
            if (
              isMountedRef.current &&
              requestIdRef.current === myRequestId &&
              activeSiteIdRef.current === targetSiteId
            ) {
              const openingBal = rawPeriod?.openingBalance ?? 0;
              openingBalanceRef.current = openingBal;
              nextCursorRef.current = page.nextCursor;
              setHasMore(page.hasMore);
              setTransactions(computeRunningBalance(page.items, openingBal));
              setSummary(summaryRes.data);
              setPeriodSummary(rawPeriod);
              setIsCached(summaryRes.isCached);
              setIsPartialCache(false);
              setLastUpdated(summaryRes.cachedAt);
              dataSync.markClean('site_cash');
              return;
            }
          } catch {
            // Fall through to cache-aware getCashTransactionsWithCache
          }
        }

        const txRes = await getCashTransactionsWithCache(
          targetSiteId,
          {
            fromDate,
            toDate,
            searchQuery: filters?.searchQuery,
            transactionType: filters?.transactionType,
          },
          userId,
          forceRefresh,
        );

        const summaryRes =
          hasFilters || txRes.isPartialCache
            ? await getCashBookSummaryWithCache(targetSiteId, userId, forceRefresh)
            : {
                data: computeCashBookSummaryFromRows(txRes.data),
                isCached: txRes.isCached,
                cachedAt: txRes.cachedAt,
              };

        let rawPeriod: CashBookPeriodSummary | null = null;
        if (fromDate && toDate) {
          rawPeriod = await getCashBookPeriodSummary(targetSiteId, fromDate, toDate).catch(() => null);
        }

        if (
          isMountedRef.current &&
          requestIdRef.current === myRequestId &&
          activeSiteIdRef.current === targetSiteId
        ) {
          const openingBal = rawPeriod?.openingBalance ?? 0;
          openingBalanceRef.current = openingBal;
          nextCursorRef.current = null;
          setHasMore(false);
          const withBalance = computeRunningBalance(txRes.data, openingBal);
          setTransactions(withBalance);
          setSummary(summaryRes.data);
          setPeriodSummary(rawPeriod);
          setIsCached(txRes.isCached || summaryRes.isCached);
          setIsPartialCache(Boolean(txRes.isPartialCache));
          setLastUpdated(txRes.cachedAt || summaryRes.cachedAt);
          dataSync.markClean('site_cash');
        }
      } catch (err) {
        if (
          isMountedRef.current &&
          requestIdRef.current === myRequestId &&
          activeSiteIdRef.current === targetSiteId
        ) {
          setError(err instanceof Error ? err.message : 'Failed to load cash book.');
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
    [siteId, filters, userId, paginated, pageSize],
  );

  // Initial load with latest-request-wins protection
  useEffect(() => {
    isMountedRef.current = true;
    activeSiteIdRef.current = siteId;
    requestIdRef.current += 1;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
    return () => {
      isMountedRef.current = false;
    };
  }, [loadData, siteId]);

  // Live sync subscription
  useEffect(() => {
    const unsub = dataSync.subscribe('site_cash', (event) => {
      if (event.action === 'invalidate') {
        loadData(false, true);
      } else {
        // Any mutation: re-fetch to recompute running balance and summaries
        loadData(false, true);
      }
    });
    return unsub;
  }, [loadData]);

  // Focus revalidation
  useFocusEffect(
    useCallback(() => {
      if (dataSync.isStale('site_cash')) {
        loadData(false, true);
      }
    }, [loadData]),
  );

  const onRefresh = useCallback(async () => {
    await loadData(true, false);
  }, [loadData]);

  const refetch = useCallback(
    async (isSilent?: boolean) => {
      const silent = isSilent ?? (transactions.length > 0);
      await loadData(false, silent, true);
    },
    [loadData, transactions.length],
  );

  const loadMore = useCallback(async () => {
    if (
      !siteId ||
      !paginated ||
      !hasMore ||
      isFetchingMoreRef.current ||
      !nextCursorRef.current
    ) {
      return;
    }
    if (!networkStatus.getNetworkState().isConnected) return;
    const myRequestId = requestIdRef.current;
    const targetSiteId = siteId;
    isFetchingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const page = await getCashTransactionsPage({
        siteId: targetSiteId,
        userId,
        fromDate: filters?.fromDate,
        toDate: filters?.toDate,
        transactionType: filters?.transactionType,
        searchQuery: filters?.searchQuery?.trim() || undefined,
        cursorDate: nextCursorRef.current.transactionDate,
        cursorCreatedAt: nextCursorRef.current.createdAt,
        cursorId: nextCursorRef.current.id,
        limit: pageSize,
      });
      if (!isMountedRef.current || activeSiteIdRef.current !== targetSiteId || requestIdRef.current !== myRequestId) return;
      nextCursorRef.current = page.nextCursor;
      setHasMore(page.hasMore);
      setTransactions((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const mergedRaw = [...prev, ...page.items.filter((t) => !seen.has(t.id))];
        return computeRunningBalance(mergedRaw, openingBalanceRef.current);
      });
    } catch (err) {
      if (isMountedRef.current && requestIdRef.current === myRequestId) {
        setLoadMoreError(err instanceof Error ? err.message : 'Failed to load more transactions');
      }
    } finally {
      if (isMountedRef.current) {
        setLoadingMore(false);
      }
      isFetchingMoreRef.current = false;
    }
  }, [siteId, paginated, hasMore, filters, userId, pageSize]);

  return {
    transactions,
    summary,
    periodSummary,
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

/**
 * Simplified hook for just the site cash summary (for Site Details card).
 */
export function useCashBookSummary(siteId: string | undefined): {
  summary: CashBookSummary | null;
  loading: boolean;
  error: string | null;
  isOffline: boolean;
  isCached: boolean;
  lastUpdated: string | null;
  refetch: () => Promise<void>;
} {
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const [summary, setSummary] = useState<CashBookSummary | null>(null);
  const [loading, setLoading] = useState(!!siteId);
  const [error, setError] = useState<string | null>(null);
  const [isCached, setIsCached] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const isMountedRef = useRef(true);

  const fetchSummary = useCallback(async () => {
    if (!siteId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getCashBookSummaryWithCache(siteId, userId);
      if (isMountedRef.current) {
        setSummary(res.data);
        setIsCached(res.isCached);
        setLastUpdated(res.cachedAt);
      }
    } catch (err) {
      if (isMountedRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to load cash summary.');
      }
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, [siteId, userId]);

  useEffect(() => {
    isMountedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchSummary();
    return () => {
      isMountedRef.current = false;
    };
  }, [fetchSummary]);

  useEffect(() => {
    const unsub = dataSync.subscribe('site_cash', () => {
      fetchSummary();
    });
    return unsub;
  }, [fetchSummary]);

  useFocusEffect(
    useCallback(() => {
      if (dataSync.isStale('site_cash')) {
        fetchSummary();
      }
    }, [fetchSummary]),
  );

  return { summary, loading, error, isOffline, isCached, lastUpdated, refetch: fetchSummary };
}
