import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router } from 'expo-router';
import { safePush, removeRouteFromHistory } from '@/lib/navigationHistory';
import { useSites } from '@/hooks/useSites';
import { useExpenses } from '@/hooks/useExpenses';
import { getExpenseSiteName, softDeleteExpense } from '@/services/expenses';
import { ExpenseCategory, ExpenseItem, PaymentStatus } from '@/types/dashboard';
import { EXPENSE_CATEGORIES } from '@/lib/constants/expenses';
import {
  formatLocalDateStr,
  isDateInCurrentMonth,
  isDateInCurrentWeek,
  isDateInCustomRange,
  isDateInPreviousMonth,
  isDateToday,
} from '@/lib/dateUtils';

export const EXPENSE_FILTER_CATEGORIES: ('All' | ExpenseCategory)[] = ['All', ...EXPENSE_CATEGORIES];
export const EXPENSE_FILTER_PERIODS = [
  'All Time',
  'This Month',
  'Last Month',
  'This Week',
  'Today',
  'Custom Range',
];

export function useExpensesScreen({
  initialSiteId,
  period,
  status,
}: {
  initialSiteId?: string;
  period?: string;
  status?: string;
}) {
  const { sites, loading: sitesLoading, error: sitesError } = useSites();
  const activeSiteIds = useMemo(() => new Set(sites.map((s) => s.id)), [sites]);
  const [prevInitialSiteId, setPrevInitialSiteId] = useState(initialSiteId);
  const [selectedSiteId, setSelectedSiteId] = useState<string>(initialSiteId || 'all');
  if (initialSiteId !== prevInitialSiteId) {
    setPrevInitialSiteId(initialSiteId);
    setSelectedSiteId(initialSiteId || 'all');
  }

  const effectiveSelectedSiteId =
    selectedSiteId !== 'all' &&
    !initialSiteId &&
    !sitesLoading &&
    !sitesError &&
    !activeSiteIds.has(selectedSiteId)
      ? 'all'
      : selectedSiteId;
  const siteId = effectiveSelectedSiteId === 'all' ? undefined : effectiveSelectedSiteId;
  const selectedSite = useMemo(
    () => (siteId ? sites.find((s) => s.id === siteId) : undefined),
    [siteId, sites],
  );
  const isSiteReadOnly = selectedSite?.status === 'Completed';

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const [selectedCategory, setSelectedCategory] = useState<'All' | ExpenseCategory>('All');

  const [prevPeriod, setPrevPeriod] = useState(period);
  const [selectedPeriod, setSelectedPeriod] = useState<string>(() =>
    period && EXPENSE_FILTER_PERIODS.includes(period) ? period : 'All Time',
  );
  if (period !== prevPeriod) {
    setPrevPeriod(period);
    if (period && EXPENSE_FILTER_PERIODS.includes(period)) {
      setSelectedPeriod(period);
    }
  }

  const [prevStatus, setPrevStatus] = useState(status);
  const [selectedPaymentStatus, setSelectedPaymentStatus] = useState<'All' | PaymentStatus>(() =>
    status === 'Pending' || status === 'Paid' ? status : 'All',
  );
  if (status !== prevStatus) {
    setPrevStatus(status);
    if (status === 'Pending' || status === 'Paid') {
      setSelectedPaymentStatus(status);
    }
  }

  const [customStartDate, setCustomStartDate] = useState<Date>(
    () => new Date(new Date().setHours(0, 0, 0, 0)),
  );
  const [customEndDate, setCustomEndDate] = useState<Date>(() => new Date());

  const [expenseToDelete, setExpenseToDelete] = useState<ExpenseItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteSuccess, setShowDeleteSuccess] = useState(false);
  const [deletedExpenseTitle, setDeletedExpenseTitle] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deletingRef = useRef(false);

  const handleEditExpense = useCallback((expense: ExpenseItem) => {
    safePush(router, { pathname: '/(app)/expenses/edit', params: { id: expense.id } });
  }, []);

  const handleDeleteExpensePress = useCallback((expense: ExpenseItem) => {
    setExpenseToDelete(expense);
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    if (!expenseToDelete || deletingRef.current || isDeleting) return;
    deletingRef.current = true;
    setIsDeleting(true);
    const expId = expenseToDelete.id;
    const title = expenseToDelete.title;
    try {
      await softDeleteExpense(expId);
      removeRouteFromHistory(`/(app)/expenses/${expId}`);
      setIsDeleting(false);
      setExpenseToDelete(null);
      setDeletedExpenseTitle(title);
      setShowDeleteSuccess(true);
    } catch (err) {
      setIsDeleting(false);
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete expense.');
    } finally {
      deletingRef.current = false;
    }
  }, [expenseToDelete, isDeleting]);

  const serverDateRange = useMemo(() => {
    const now = new Date();
    if (selectedPeriod === 'Today') {
      const today = formatLocalDateStr(now);
      return { fromDate: today, toDate: today };
    }
    if (selectedPeriod === 'This Week') {
      const d = new Date(now);
      const day = d.getDay();
      const diff = d.getDate() - day + (day === 0 ? -6 : 1);
      d.setDate(diff);
      return { fromDate: formatLocalDateStr(d), toDate: formatLocalDateStr(now) };
    }
    if (selectedPeriod === 'This Month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { fromDate: formatLocalDateStr(start), toDate: formatLocalDateStr(now) };
    }
    if (selectedPeriod === 'Last Month') {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      return { fromDate: formatLocalDateStr(start), toDate: formatLocalDateStr(end) };
    }
    if (selectedPeriod === 'Custom Range') {
      return {
        fromDate: formatLocalDateStr(customStartDate),
        toDate: formatLocalDateStr(customEndDate),
      };
    }
    return { fromDate: undefined, toDate: undefined };
  }, [selectedPeriod, customStartDate, customEndDate]);

  const {
    expenses,
    loading,
    loadingMore,
    loadMoreError,
    hasMore,
    refreshing,
    error,
    isOffline,
    isPartialCache,
    summaryStats,
    lastUpdated,
    refetch,
    onRefresh,
    loadMore,
  } = useExpenses(siteId, {
    paginated: true,
    pageSize: 20,
    category: selectedCategory,
    paymentStatus: selectedPaymentStatus,
    fromDate: serverDateRange.fromDate,
    toDate: serverDateRange.toDate,
    searchQuery: debouncedSearchQuery,
  });

  const mappedExpenses = useMemo<ExpenseItem[]>(() => {
    const shouldFilterBySites = !sitesLoading && !sitesError;
    return expenses
      .filter((e) => !shouldFilterBySites || activeSiteIds.has(e.site_id))
      .map((e) => ({
        id: e.id,
        title: e.title,
        amount: e.amount || 0,
        category: e.category as ExpenseCategory,
        siteId: e.site_id,
        siteName: getExpenseSiteName(e),
        expenseDate: e.expense_date,
        vendor: e.vendor ?? '',
        paymentStatus: e.payment_status as PaymentStatus,
        reference: e.reference ?? undefined,
        notes: e.notes ?? undefined,
      }));
  }, [expenses, sitesLoading, sitesError, activeSiteIds]);

  const filteredExpenses = useMemo(() => {
    return mappedExpenses.filter((e) => {
      const matchCategory = selectedCategory === 'All' || e.category === selectedCategory;
      const matchPaymentStatus =
        selectedPaymentStatus === 'All' || e.paymentStatus === selectedPaymentStatus;
      const matchSiteParam = !siteId || e.siteId === siteId;

      const query = searchQuery.toLowerCase().trim();
      const matchSearch =
        !query ||
        (e.title && e.title.toLowerCase().includes(query)) ||
        (e.siteName && e.siteName.toLowerCase().includes(query)) ||
        (e.vendor && e.vendor.toLowerCase().includes(query)) ||
        (e.category && e.category.toLowerCase().includes(query)) ||
        (e.reference && e.reference.toLowerCase().includes(query)) ||
        (e.notes && e.notes.toLowerCase().includes(query));

      let matchPeriod = true;
      if (selectedPeriod === 'This Month') {
        matchPeriod = isDateInCurrentMonth(e.expenseDate);
      } else if (selectedPeriod === 'Last Month') {
        matchPeriod = isDateInPreviousMonth(e.expenseDate);
      } else if (selectedPeriod === 'Today') {
        matchPeriod = isDateToday(e.expenseDate);
      } else if (selectedPeriod === 'This Week') {
        matchPeriod = isDateInCurrentWeek(e.expenseDate);
      } else if (selectedPeriod === 'Custom Range') {
        matchPeriod = isDateInCustomRange(e.expenseDate, customStartDate, customEndDate);
      }

      return matchCategory && matchPaymentStatus && matchSiteParam && matchSearch && matchPeriod;
    });
  }, [
    mappedExpenses,
    selectedCategory,
    selectedPaymentStatus,
    siteId,
    searchQuery,
    selectedPeriod,
    customStartDate,
    customEndDate,
  ]);

  const stats = useMemo(() => {
    if (summaryStats) return summaryStats;
    const totalAmount = mappedExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
    const thisMonthAmount = mappedExpenses
      .filter((e) => isDateInCurrentMonth(e.expenseDate))
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const pendingAmount = mappedExpenses
      .filter((e) => e.paymentStatus === 'Pending')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const activeSites = new Set(mappedExpenses.map((e) => e.siteId).filter(Boolean)).size;

    return { totalAmount, thisMonthAmount, pendingAmount, activeSites };
  }, [mappedExpenses, summaryStats]);

  const resetAllFilters = useCallback(() => {
    setSearchQuery('');
    setSelectedPeriod('All Time');
    setSelectedCategory('All');
    setSelectedPaymentStatus('All');
  }, []);

  return {
    sites,
    effectiveSelectedSiteId,
    setSelectedSiteId,
    siteId,
    isSiteReadOnly,
    searchQuery,
    setSearchQuery,
    debouncedSearchQuery,
    selectedCategory,
    setSelectedCategory,
    selectedPeriod,
    setSelectedPeriod,
    selectedPaymentStatus,
    setSelectedPaymentStatus,
    customStartDate,
    setCustomStartDate,
    customEndDate,
    setCustomEndDate,
    expenses,
    filteredExpenses,
    loading,
    loadingMore,
    loadMoreError,
    hasMore,
    refreshing,
    error,
    isOffline,
    isPartialCache,
    summaryStats,
    stats,
    lastUpdated,
    refetch,
    onRefresh,
    loadMore,
    expenseToDelete,
    setExpenseToDelete,
    isDeleting,
    showDeleteSuccess,
    setShowDeleteSuccess,
    deletedExpenseTitle,
    deleteError,
    setDeleteError,
    handleEditExpense,
    handleDeleteExpensePress,
    handleConfirmDelete,
    resetAllFilters,
  };
}
