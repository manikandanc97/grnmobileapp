import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { ExpenseWithSite, getExpensesWithCache, getExpenseById } from '@/services/expenses';
import { offlineStorage } from '@/services/offlineStorage';
import { dataSync } from '@/lib/dataSync';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from './useNetworkStatus';

export interface UseExpensesResult {
  expenses: ExpenseWithSite[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  isOffline: boolean;
  isCached: boolean;
  lastUpdated: string | null;
  refetch: (isSilent?: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function useExpenses(siteId?: string, options?: { enabled?: boolean }): UseExpensesResult {
  const enabled = options?.enabled ?? true;
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const [expenses, setExpenses] = useState<ExpenseWithSite[]>([]);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isCached, setIsCached] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const isFetchingRef = useRef(false);
  const isMountedRef = useRef(true);

  const loadData = useCallback(
    async (isRefresh = false, isSilent = false, forceRefresh = isRefresh) => {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;

      if (isRefresh) {
        setRefreshing(true);
      } else if (!isSilent) {
        let showedCache = false;
        if (userId) {
          const cached = await offlineStorage.get<ExpenseWithSite[]>(userId, `expenses_${siteId || 'all'}`);
          if (cached?.data && isMountedRef.current) {
            setExpenses(cached.data);
            setIsCached(true);
            setLastUpdated(cached.cachedAt);
            setLoading(false);
            showedCache = true;
          }
        }
        if (!showedCache && isMountedRef.current) {
          setLoading(true);
        }
      }
      setError(null);

      try {
        const res = await getExpensesWithCache(siteId, userId, forceRefresh);
        if (isMountedRef.current) {
          setExpenses(res.data);
          setIsCached(res.isCached);
          setLastUpdated(res.cachedAt);
          dataSync.markClean('expenses');
        }
      } catch (err) {
        if (isMountedRef.current) {
          const message = err instanceof Error ? err.message : 'Unable to load expenses.';
          setError(message);
        }
      } finally {
        if (isMountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
        isFetchingRef.current = false;
      }
    },
    [siteId, userId],
  );

  // Initial load — single authoritative fetch path
  useEffect(() => {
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

  return { expenses, loading: enabled ? loading : false, refreshing, error, isOffline, isCached, lastUpdated, refetch, onRefresh };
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

  const isFetchingRef = useRef(false);
  const isMountedRef = useRef(true);

  const loadDetail = useCallback(async (targetId: string, isSilent = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    if (!isSilent) {
      setLoading(true);
    }
    setError(null);

    try {
      const data = await getExpenseById(targetId);
      if (isMountedRef.current) {
        if (!data) {
          setExpense(null);
          setError('Expense not found.');
        } else {
          setExpense(data);
        }
      }
    } catch (err) {
      if (isMountedRef.current) {
        const message = err instanceof Error ? err.message : 'Unable to load expense details.';
        setError(message);
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
      isFetchingRef.current = false;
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

