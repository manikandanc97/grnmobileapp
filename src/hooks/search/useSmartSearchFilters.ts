import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatLocalDateStr } from '@/lib/dateUtils';
import {
  type PeriodFilter,
  computeReportDateRange,
  validateReportDateRange,
} from '@/lib/reportsCalculations';
import type { SiteItem } from '@/types/dashboard';

export const PERIOD_OPTIONS: { key: PeriodFilter; label: string }[] = [
  { key: 'all', label: 'All Time' },
  { key: 'daily', label: 'Today' },
  { key: 'weekly', label: 'This Week' },
  { key: 'monthly', label: 'This Month' },
  { key: 'custom', label: 'Custom Date Range' },
];

export function useSmartSearchFilters(sites: SiteItem[], routeSiteId?: string) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [userSiteSelection, setUserSiteSelection] = useState<{
    routeSiteId?: string;
    siteId: string;
  } | null>(null);
  const userSiteId =
    userSiteSelection && userSiteSelection.routeSiteId === routeSiteId ? userSiteSelection.siteId : '';
  const setSelectedSiteId = useCallback(
    (nextSiteId: string) => setUserSiteSelection({ routeSiteId, siteId: nextSiteId }),
    [routeSiteId],
  );
  const selectedSiteId = userSiteId || routeSiteId || 'all';
  const [period, setPeriod] = useState<PeriodFilter>('all');

  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return formatLocalDateStr(d);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => formatLocalDateStr(new Date()));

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

  const currentPeriodLabel = PERIOD_OPTIONS.find((p) => p.key === period)?.label || 'All Time';
  const selectedSiteLabel =
    selectedSiteId === 'all'
      ? 'All Sites'
      : sites.find((s) => s.id === selectedSiteId)?.name || 'Selected Site';

  return {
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
    dateRangeValidation,
    dateRange,
    currentPeriodLabel,
    selectedSiteLabel,
  };
}
