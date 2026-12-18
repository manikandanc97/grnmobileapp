import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  ExpenseWithSite,
  getExpensesWithCache,
  getExpensesPage,
  getExpenseSummaryStats,
} from '@/services/expenses';
import { offlineStorage } from '@/services/offlineStorage';
import { dataSync } from '@/lib/dataSync';
import { networkStatus } from '@/services/networkStatus';
import { isDateInCurrentMonth } from '@/lib/dateUtils';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from './useNetworkStatus';
import {
  useExpenseDetails,
  type UseExpenseDetailsResult,
} from '@/hooks/expenses/useExpenseDetails';

export { useExpenseDetails };
export type { UseExpenseDetailsResult };

export interface ExpenseSummaryStats {
  totalAmount: number;
  thisMonthAmount: number;
  pendingAmount: number;
  activeSites: number;
}

export interface UseExpensesResult {
  expenses: ExpenseWithSite[];
  loading: boolean;
  loadingMore: boolean;
  loadMoreError: string | null;
  hasMore: boolean;
  refreshing: boolean;
  error: string | null;
  isOffline: boolean;
  isCached: boolean;
  isPartialCache: boolean;
  summaryStats: ExpenseSummaryStats | null;
  lastUpdated: string | null;
  refetch: (isSilent?: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
  loadMore: () => Promise<void>;
}

export interface UseExpensesOptions {
  enabled?: boolean;
  paginated?: boolean;
  pageSize?: number;
  category?: string;
  paymentStatus?: string;
  fromDate?: string;
  toDate?: string;
  searchQuery?: string;
}

export function useExpenses(siteId?: string, options?: UseExpensesOptions): UseExpensesResult {
  const enabled = options?.enabled ?? true;
  const paginated = options?.paginated ?? false;
  const pageSize = options?.pageSize ?? 20;
  const category = options?.category && options.category !== 'All' ? options.category : undefined;
  const paymentStatus = options?.paymentStatus && options.paymentStatus !== 'All' ? options.paymentStatus : undefined;
  const fromDate = options?.fromDate || undefined;
  const toDate = options?.toDate || undefined;
  const searchQuery = options?.searchQuery?.trim() || undefined;
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const [expenses, setExpenses] = useState<ExpenseWithSite[]>([]);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isCached, setIsCached] = useState<boolean>(false);
  const [isPartialCache, setIsPartialCache] = useState<boolean>(false);
  const [summaryStats, setSummaryStats] = useState<ExpenseSummaryStats | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const requestIdRef = useRef(0);
  const activeSiteIdRef = useRef<string | undefined>(siteId);
  const nextCursorRef = useRef<{ expenseDate: string; id: string } | null>(null);
  const isFetchingMoreRef = useRef(false);
  const isMountedRef = useRef(true);

  const loadData = useCallback(
    async (isRefresh = false, isSilent = false, forceRefresh = isRefresh) => {
      const myRequestId = ++requestIdRef.current;
      const targetSiteId = siteId;
      setLoadMoreError(null);

      if (isRefresh) {
        setRefreshing(true);
      } else if (!isSilent) {
        let showedCache = false;
        if (userId) {
          const cached = await offlineStorage.get<ExpenseWithSite[]>(userId, `expenses_${targetSiteId || 'all'}`);
          if (
            cached?.data &&
            isMountedRef.current &&
            requestIdRef.current === myRequestId &&
            activeSiteIdRef.current === targetSiteId
          ) {
            setExpenses(cached.data);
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
            const [page, computedSummary] = await Promise.all([
              getExpensesPage({
                siteId: targetSiteId,
                category,
                paymentStatus,
                fromDate,
                toDate,
                searchQuery,
                limit: pageSize,
              }),
              getExpenseSummaryStats(targetSiteId, isDateInCurrentMonth),
            ]);
            if (
              isMountedRef.current &&
              requestIdRef.current === myRequestId &&
              activeSiteIdRef.current === targetSiteId
            ) {
              nextCursorRef.current = page.nextCursor;
              setHasMore(page.hasMore);
              setExpenses(page.items);
              setIsCached(false);
              setIsPartialCache(false);
              setSummaryStats(computedSummary);
              setLastUpdated(null);
              dataSync.markClean('expenses');
              return;
            }
          } catch {
            // Fall through to cache-aware getExpensesWithCache
          }
        }

        const res = await getExpensesWithCache(targetSiteId, userId, forceRefresh);
        if (
          isMountedRef.current &&
          requestIdRef.current === myRequestId &&
          activeSiteIdRef.current === targetSiteId
        ) {
          nextCursorRef.current = null;
          setHasMore(false);
          setExpenses(res.data);
          setIsCached(res.isCached);
          setIsPartialCache(Boolean(res.isPartialCache));
          setSummaryStats(null);
          setLastUpdated(res.cachedAt);
          dataSync.markClean('expenses');
        }
      } catch (err) {
        if (
          isMountedRef.current &&
          requestIdRef.current === myRequestId &&
          activeSiteIdRef.current === targetSiteId
        ) {
          const message = err instanceof Error ? err.message : 'Unable to load expenses.';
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
    [siteId, userId, paginated, pageSize, category, paymentStatus, fromDate, toDate, searchQuery],
  );

  useEffect(() => {
    activeSiteIdRef.current = siteId;
    requestIdRef.current += 1;
    if (!enabled) return;
    isMountedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData();
    return () => {
      isMountedRef.current = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const unsubscribeExpenses = dataSync.subscribe('expenses', (event) => {
      if (event.action === 'create') {
        const newExpense = event.payload;
        if (!siteId || newExpense.site_id === siteId) {
          setExpenses((prev) => {
            const exists = prev.some((e) => e.id === newExpense.id);
            if (exists) {
              return prev.map((e) => (e.id === newExpense.id ? newExpense : e));
            }
            return [newExpense, ...prev];
          });
        }
      } else if (event.action === 'update') {
        const updated = event.payload;
        if (!siteId || updated.site_id === siteId) {
          setExpenses((prev) =>
            prev.map((e) => (e.id === updated.id ? updated : e)),
          );
        } else {
          setExpenses((prev) => prev.filter((e) => e.id !== updated.id));
        }
      } else if (event.action === 'delete') {
        setExpenses((prev) => prev.filter((e) => e.id !== event.payload.id));
      } else if (event.action === 'invalidate') {
        loadData(false, true);
      }
    });

    const unsubscribeSites = dataSync.subscribe('sites', (event) => {
      if (event.action === 'delete') {
        setExpenses((prev) => prev.filter((e) => e.site_id !== event.payload.id));
      } else if (event.action === 'invalidate') {
        loadData(false, true);
      }
    });

    return () => {
      unsubscribeExpenses();
      unsubscribeSites();
    };
  }, [siteId, enabled, loadData]);

  useFocusEffect(
    useCallback(() => {
      if (enabled && dataSync.isStale('expenses')) {
        loadData(false, true);
      }
    }, [enabled, loadData]),
  );

  const onRefresh = useCallback(async () => {
    await loadData(true, false);
  }, [loadData]);

  const refetch = useCallback(
    async (isSilent?: boolean) => {
      const silent = isSilent ?? (expenses.length > 0);
      await loadData(false, silent, true);
    },
    [loadData, expenses.length],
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
      const page = await getExpensesPage({
        siteId: targetSiteId,
        category,
        paymentStatus,
        fromDate,
        toDate,
        searchQuery,
        cursorDate: nextCursorRef.current.expenseDate,
        cursorId: nextCursorRef.current.id,
        limit: pageSize,
      });
      if (!isMountedRef.current || activeSiteIdRef.current !== targetSiteId || requestIdRef.current !== myRequestId) return;
      nextCursorRef.current = page.nextCursor;
      setHasMore(page.hasMore);
      setExpenses((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        return [...prev, ...page.items.filter((e) => !seen.has(e.id))];
      });
    } catch (err) {
      if (isMountedRef.current && requestIdRef.current === myRequestId) {
        setLoadMoreError(err instanceof Error ? err.message : 'Failed to load more expenses');
      }
    } finally {
      if (isMountedRef.current) {
        setLoadingMore(false);
      }
      isFetchingMoreRef.current = false;
    }
  }, [enabled, paginated, hasMore, siteId, pageSize, category, paymentStatus, fromDate, toDate, searchQuery]);

  return {
    expenses,
    loading: enabled ? loading : false,
    loadingMore,
    loadMoreError,
    hasMore,
    refreshing,
    error,
    isOffline,
    isCached,
    isPartialCache,
    summaryStats,
    lastUpdated,
    refetch,
    onRefresh,
    loadMore,
  };
}
