import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { ExpenseWithSite, getExpenseById } from '@/services/expenses';
import { dataSync } from '@/lib/dataSync';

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

  useFocusEffect(
    useCallback(() => {
      if (id && dataSync.isStale('expenses')) {
        loadDetail(id, true);
      }
    }, [id, loadDetail]),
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
