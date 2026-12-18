import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
  hasActiveSiteAccountFilters,
  type LedgerDateRangeFilter,
  type LedgerTransactionTypeFilter,
  type SiteAccountLedgerFilters,
} from '@/lib/siteAccountsLedger';

export function useSiteAccountFilters() {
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

  const hasActiveFilters = useMemo(
    () => filtersAreActive || searchQuery.trim().length > 0,
    [filtersAreActive, searchQuery],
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

  return {
    searchQuery,
    setSearchQuery,
    debouncedQuery,
    transactionType,
    dateRange,
    customStartDate,
    customEndDate,
    activeFilters,
    filtersAreActive,
    hasActiveFilters,
    applyFacetFilters,
    resetFilters,
  };
}
