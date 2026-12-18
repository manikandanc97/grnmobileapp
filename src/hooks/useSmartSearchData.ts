import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router } from 'expo-router';
import { useAuth } from '@/providers/AuthProvider';
import { useSites } from '@/hooks/useSites';
import {
  fetchAllReportsForExport,
  fetchReportsLedgerPage,
  invalidateReportsCache,
  type ReportsLedgerCursor,
} from '@/services/reports';
import { formatLocalDateStr } from '@/lib/dateUtils';
import {
  type PeriodFilter,
  computeReportDateRange,
  validateReportDateRange,
} from '@/lib/reportsCalculations';
import {
  groupReportEntriesByDate,
  type SmartSearchEntry,
  type SmartSearchResult,
} from '@/lib/smartSearch';
import { safePush } from '@/lib/navigationHistory';
import { createSmartSearchReportSnapshot, type ReportFormat } from '@/lib/reportExport';
import { registerReportSnapshot } from '@/lib/reportPreviewStore';
import { dataSync } from '@/lib/dataSync';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';

const PAGE_SIZE = 20;

export const PERIOD_OPTIONS: { key: PeriodFilter; label: string }[] = [
  { key: 'all', label: 'All Time' },
  { key: 'daily', label: 'Today' },
  { key: 'weekly', label: 'This Week' },
  { key: 'monthly', label: 'This Month' },
  { key: 'custom', label: 'Custom Date Range' },
];

export function useSmartSearchData(siteId?: string) {
  const { userId } = useAuth();
  const { sites } = useSites();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [userSiteSelection, setUserSiteSelection] = useState<{
    routeSiteId?: string;
    siteId: string;
  } | null>(null);
  const userSiteId =
    userSiteSelection && userSiteSelection.routeSiteId === siteId ? userSiteSelection.siteId : '';
  const setSelectedSiteId = useCallback(
    (nextSiteId: string) => setUserSiteSelection({ routeSiteId: siteId, siteId: nextSiteId }),
    [siteId],
  );
  const selectedSiteId = userSiteId || siteId || 'all';
  const [period, setPeriod] = useState<PeriodFilter>('all');

  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return formatLocalDateStr(d);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => formatLocalDateStr(new Date()));

  const [entries, setEntries] = useState<SmartSearchEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<ReportsLedgerCursor | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [matchingCount, setMatchingCount] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedEntry, setSelectedEntry] = useState<SmartSearchEntry | null>(null);
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [exporting, setExporting] = useState(false);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const exportingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const dateRangeValidation = useMemo(() => {
    if (period !== 'custom') return { valid: true };
    return validateReportDateRange(customStart, customEnd);
  }, [period, customStart, customEnd]);

  const dateRange = useMemo(
    () => computeReportDateRange(period, customStart, customEnd),
    [period, customStart, customEnd],
  );

  const sitesKey = useMemo(() => sites.map((s) => s.id).join(','), [sites]);
  const activeSiteIds = useMemo(() => new Set(sitesKey ? sitesKey.split(',') : []), [sitesKey]);

  const loadLedgerData = useCallback(
    async (forceRefresh = false) => {
      if (!userId) return;

      const myReqId = ++requestIdRef.current;
      loadingMoreRef.current = false;
      setLoadingMore(false);
      if (!hasLoadedRef.current && !forceRefresh) {
        setLoading(true);
      }
      setSearchError(null);

      try {
        const scopedSiteId = selectedSiteId !== 'all' ? selectedSiteId : undefined;
        const page = await fetchReportsLedgerPage({
          userId,
          sites,
          siteId: scopedSiteId,
          activeSiteIds,
          dateRange,
          searchQuery: debouncedQuery,
          cursor: null,
          limit: PAGE_SIZE,
          forceRefresh,
        });

        if (requestIdRef.current !== myReqId || !mountedRef.current) return;

        setEntries(page.entries);
        setNextCursor(page.nextCursor);
        setHasMore(page.hasMore);
        setMatchingCount(page.matchingCount);
        setTotalAmount(page.totalAmount);
        hasLoadedRef.current = true;
      } catch (err) {
        if (requestIdRef.current === myReqId && mountedRef.current) {
          setSearchError(
            parseAppError(err, 'Unable to load report records. Please try again.').message,
          );
        }
      } finally {
        if (requestIdRef.current === myReqId && mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [userId, sites, activeSiteIds, selectedSiteId, dateRange, debouncedQuery],
  );

  useEffect(() => {
    void Promise.resolve().then(() => {
      if (mountedRef.current) {
        void loadLedgerData(false);
      }
    });
  }, [loadLedgerData]);

  useEffect(() => {
    const handleSync = () => {
      invalidateReportsCache(userId);
      void loadLedgerData(true);
    };
    const unsubMat = dataSync.subscribe('materials', handleSync);
    const unsubExp = dataSync.subscribe('expenses', handleSync);
    const unsubLab = dataSync.subscribe('site_labor', handleSync);
    const unsubSites = dataSync.subscribe('sites', handleSync);
    return () => {
      unsubMat();
      unsubExp();
      unsubLab();
      unsubSites();
    };
  }, [loadLedgerData, userId]);

  const onRefresh = async () => {
    setRefreshing(true);
    invalidateReportsCache(userId);
    await loadLedgerData(true);
    if (mountedRef.current) {
      setRefreshing(false);
    }
  };

  const searchResult: SmartSearchResult = useMemo(
    () => ({
      entries,
      matchingCount,
      totalAmount,
    }),
    [entries, matchingCount, totalAmount],
  );

  const groupedListItems = useMemo(
    () => groupReportEntriesByDate(entries),
    [entries],
  );

  const loadMoreResults = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMoreRef.current || !userId) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const myReqId = requestIdRef.current;

    try {
      const scopedSiteId = selectedSiteId !== 'all' ? selectedSiteId : undefined;
      const page = await fetchReportsLedgerPage({
        userId,
        sites,
        siteId: scopedSiteId,
        activeSiteIds,
        dateRange,
        searchQuery: debouncedQuery,
        cursor: nextCursor,
        limit: PAGE_SIZE,
      });

      if (requestIdRef.current !== myReqId || !mountedRef.current) return;

      setEntries((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const appended = page.entries.filter((item) => !seen.has(item.id));
        return [...prev, ...appended];
      });
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
      setMatchingCount(page.matchingCount);
      setTotalAmount(page.totalAmount);
    } catch (err) {
      if (requestIdRef.current === myReqId && mountedRef.current) {
        toast.error(
          'Load More Failed',
          parseAppError(err, 'Unable to load more report entries.').message,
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
    userId,
    sites,
    selectedSiteId,
    activeSiteIds,
    dateRange,
    debouncedQuery,
  ]);

  const currentPeriodLabel = PERIOD_OPTIONS.find((p) => p.key === period)?.label || 'All Time';
  const selectedSiteLabel =
    selectedSiteId === 'all'
      ? 'All Sites'
      : sites.find((s) => s.id === selectedSiteId)?.name || 'Selected Site';

  const handleExport = async (format: ReportFormat) => {
    if (exportingRef.current || exporting || searchResult.matchingCount === 0) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const scopedSiteId = selectedSiteId !== 'all' ? selectedSiteId : undefined;
      const fullResult = await fetchAllReportsForExport({
        userId,
        sites,
        siteId: scopedSiteId,
        activeSiteIds,
        dateRange,
        searchQuery: debouncedQuery,
      });
      const snapshot = createSmartSearchReportSnapshot({
        format,
        result: fullResult,
        meta: {
          searchQuery: debouncedQuery,
          siteLabel: selectedSiteLabel,
          dateRange,
        },
      });
      const snapshotId = registerReportSnapshot(snapshot);
      if (mountedRef.current) {
        setExportModalVisible(false);
      }
      safePush(router, {
        pathname: '/reports/preview',
        params: { id: snapshotId },
      });
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Preview Failed',
          parseAppError(err, 'Could not prepare report preview.').message,
          undefined,
          `reports-export-err:${Date.now()}`,
        );
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) {
        setExporting(false);
      }
    }
  };

  const effectiveSearchError =
    period === 'custom' && !dateRangeValidation.valid
      ? dateRangeValidation.error || 'Start date cannot be after end date.'
      : searchError;

  return {
    sites,
    query,
    setQuery,
    debouncedQuery,
    selectedSiteId,
    setSelectedSiteId,
    period,
    setPeriod,
    customStart,
    setCustomStart,
    customEnd,
    setCustomEnd,
    loading,
    loadingMore,
    refreshing,
    effectiveSearchError,
    loadLedgerData,
    onRefresh,
    searchResult,
    groupedListItems,
    hasMore,
    loadMoreResults,
    currentPeriodLabel,
    selectedSiteLabel,
    selectedEntry,
    setSelectedEntry,
    exportModalVisible,
    setExportModalVisible,
    exporting,
    handleExport,
  };
}
