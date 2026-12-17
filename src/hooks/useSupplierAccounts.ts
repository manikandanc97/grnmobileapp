import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dataSync } from '@/lib/dataSync';
import { parseAppError } from '@/lib/errorHandler';
import { isDateStrInRange, type ReportDateRange } from '@/lib/reportsCalculations';
import {
  buildSupplierAccountView,
  buildSupplierDirectory,
  type SupplierAccountView,
  type SupplierDirectoryItem,
  type SupplierLedgerEntry,
} from '@/lib/supplierAccounts';
import { getCrossSiteSupplierLedger } from '@/services/supplierAccounts';

export interface UseSupplierAccountsParams {
  userId?: string;
  sites: readonly { id: string; name: string }[];
  selectedSiteId: string;
  dateRange: ReportDateRange;
  searchQuery: string;
  selectedSupplierKey: string | null;
  enabled?: boolean;
}

export interface UseSupplierAccountsResult {
  allEntries: SupplierLedgerEntry[];
  directory: SupplierDirectoryItem[];
  selectedView: SupplierAccountView | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  isCached: boolean;
  cachedAt: string | null;
  refresh: (force?: boolean) => Promise<void>;
}

export function useSupplierAccounts({
  userId,
  sites,
  selectedSiteId,
  dateRange,
  searchQuery,
  selectedSupplierKey,
  enabled = true,
}: UseSupplierAccountsParams): UseSupplierAccountsResult {
  const [allEntries, setAllEntries] = useState<SupplierLedgerEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCached, setIsCached] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  const requestIdRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const load = useCallback(
    async (forceRefresh = false) => {
      if (!enabled || !userId) return;
      const myReqId = ++requestIdRef.current;

      if (forceRefresh) {
        setRefreshing(true);
      } else if (!hasLoadedOnceRef.current) {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await getCrossSiteSupplierLedger({
          userId,
          sites,
          forceRefresh,
        });
        if (requestIdRef.current !== myReqId) return;
        hasLoadedOnceRef.current = true;
        setAllEntries(res.entries);
        setIsCached(res.isCached);
        setCachedAt(res.cachedAt);
      } catch (err) {
        if (requestIdRef.current !== myReqId) return;
        setError(parseAppError(err, 'Failed to load supplier accounts.').message);
      } finally {
        if (requestIdRef.current === myReqId) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [enabled, userId, sites],
  );

  useEffect(() => {
    if (enabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void load(false);
    }
  }, [enabled, load]);

  useEffect(() => {
    if (!enabled) return;
    const handleSync = () => {
      void load(true);
    };
    const unsubExp = dataSync.subscribe('expenses', handleSync);
    const unsubMat = dataSync.subscribe('materials', handleSync);
    return () => {
      unsubExp();
      unsubMat();
    };
  }, [enabled, load]);

  const filteredEntries = useMemo(() => {
    const siteFilter = (selectedSiteId ?? '').trim();
    const hasSiteFilter = Boolean(siteFilter && siteFilter !== 'all');
    const hasDateFilter = Boolean(dateRange && !dateRange.isAllTime);
    if (!hasSiteFilter && !hasDateFilter) return allEntries;
    return allEntries.filter((entry) => {
      if (hasSiteFilter && entry.siteId !== siteFilter) return false;
      if (hasDateFilter && !isDateStrInRange(entry.date, dateRange)) return false;
      return true;
    });
  }, [allEntries, selectedSiteId, dateRange]);

  const directory = useMemo(
    () => buildSupplierDirectory(filteredEntries, searchQuery),
    [filteredEntries, searchQuery],
  );

  const selectedView = useMemo(() => {
    if (!selectedSupplierKey) return null;
    return buildSupplierAccountView({
      allOwnerEntries: allEntries,
      supplierKey: selectedSupplierKey,
      selectedSiteId,
      dateRange,
    });
  }, [allEntries, selectedSupplierKey, selectedSiteId, dateRange]);

  return {
    allEntries,
    directory,
    selectedView,
    loading,
    refreshing,
    error,
    isCached,
    cachedAt,
    refresh: load,
  };
}
