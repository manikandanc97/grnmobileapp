import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { ExpenseWithSite, getExpensesWithCache, getExpensesPage, getExpenseById } from '@/services/expenses';
import { offlineStorage } from '@/services/offlineStorage';
import { dataSync } from '@/lib/dataSync';
import { networkStatus } from '@/services/networkStatus';
import { fetchAllSupabasePages } from '@/lib/requestCache';
import { supabase } from '@/lib/supabase';
import { isDateInCurrentMonth } from '@/lib/dateUtils';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from './useNetworkStatus';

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
            const page = await getExpensesPage({
              siteId: targetSiteId,
              category,
              paymentStatus,
              fromDate,
              toDate,
              searchQuery,
              limit: pageSize,
            });
            const rows = await fetchAllSupabasePages<{
              amount: number;
              expense_date: string;
              payment_status: string;
              site_id: string;
            }>(() => {
              let q = supabase
                .from('expenses')
                .select('amount, expense_date, payment_status, site_id, sites!inner(deleted_at)')
                .is('deleted_at', null)
                .is('sites.deleted_at', null)
                .order('id', { ascending: true });
              if (targetSiteId) {
                q = q.eq('site_id', targetSiteId);
              }
              return q;
            });
            const totalAmount = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
            const thisMonthAmount = rows
              .filter((r) => isDateInCurrentMonth(r.expense_date))
              .reduce((s, r) => s + Number(r.amount || 0), 0);
            const pendingAmount = rows
              .filter((r) => r.payment_status === 'Pending')
              .reduce((s, r) => s + Number(r.amount || 0), 0);
            const activeSites = new Set(rows.map((r) => r.site_id).filter(Boolean)).size;
            const computedSummary: ExpenseSummaryStats = { totalAmount, thisMonthAmount, pendingAmount, activeSites };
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

  // Initial load — single authoritative fetch path with latest-request-wins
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


  // Live synchronization subscription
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
            prev.map((e) => (e.id === updated.id ? updated : e))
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

  // Intelligent navigation focus revalidation (only if marked stale)
  useFocusEffect(
    useCallback(() => {
      if (enabled && dataSync.isStale('expenses')) {
        loadData(false, true);
      }
    }, [enabled, loadData])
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

export interface UseExpenseDetailsResult {
  expense: ExpenseWithSite | null;
  loading: boolean;
  error: string | null;
  refetch: (isSilent?: boolean) => Promise<void>;
}

export function useExpenseDetails(id: string | undefined): UseExpenseDetailsResult {
  const [expense, setExpense] = useState<ExpenseWithSite | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(id));
  const [error, setError] = useState<string | null>(id ? null : 'Invalid expense ID.');

  const detailRequestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  const loadDetail = useCallback(async (targetId: string, isSilent = false) => {
    const myRequestId = ++detailRequestIdRef.current;

    if (!isSilent) {
      setLoading(true);
    }
    setError(null);

    try {
      const data = await getExpenseById(targetId);
      if (isMountedRef.current && detailRequestIdRef.current === myRequestId) {
        if (!data) {
          setExpense(null);
          setError('Expense not found.');
        } else {
          setExpense(data);
        }
      }
    } catch (err) {
      if (isMountedRef.current && detailRequestIdRef.current === myRequestId) {
        const message = err instanceof Error ? err.message : 'Unable to load expense details.';
        setError(message);
      }
    } finally {
      if (isMountedRef.current && detailRequestIdRef.current === myRequestId) {
        setLoading(false);
      }
    }
  }, []);

  // Initial load — single authoritative fetch path
  useEffect(() => {
    if (!id) return;
    isMountedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadDetail(id);
    return () => {
      isMountedRef.current = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);


  // Live synchronization for detail view
  useEffect(() => {
    if (!id) return;

    const unsubscribe = dataSync.subscribe('expenses', (event) => {
      if (event.action === 'update' && event.payload.id === id) {
        setExpense(event.payload);
      } else if (event.action === 'delete' && event.payload.id === id) {
        setExpense(null);
        setError('Expense has been deleted.');
      } else if (event.action === 'invalidate') {
        loadDetail(id, true);
      }
    });

    return unsubscribe;
  }, [id, loadDetail]);

  // Revalidate on focus if stale
  useFocusEffect(
    useCallback(() => {
      if (id && dataSync.isStale('expenses')) {
        loadDetail(id, true);
      }
    }, [id, loadDetail])
  );

  const refetch = useCallback(
    async (isSilent?: boolean) => {
      if (!id) return;
      const silent = isSilent ?? (expense !== null);
      await loadDetail(id, silent);
    },
    [id, loadDetail, expense],
  );

  return { expense, loading, error, refetch };
}

