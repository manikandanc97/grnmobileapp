import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  RefreshControl,
  Platform,
  ActivityIndicator,
  Text,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { safePush, removeRouteFromHistory } from '@/lib/navigationHistory';
import { IndianRupee } from 'lucide-react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { useSites } from '@/hooks/useSites';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';

import { ExpenseCategory, ExpenseItem, PaymentStatus } from '@/types/dashboard';
import { ExpenseSummaryCard } from '@/components/expenses/ExpenseSummaryCard';
import { ExpenseFilter } from '@/components/expenses/ExpenseFilter';
import { ExpenseCard } from '@/components/expenses/ExpenseCard';
import { useExpenses } from '@/hooks/useExpenses';
import { getExpenseSiteName, softDeleteExpense } from '@/services/expenses';

import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { DateField } from '@/components/ui/DateField';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { SearchBar } from '@/components/ui/SearchBar';
import { ExpensesListSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { AppButton } from '@/components/ui/Button';
import { parseAppError } from '@/lib/errorHandler';

import { EXPENSE_CATEGORIES } from '@/lib/constants/expenses';
import {
  formatLocalDateStr,
  isDateInCurrentMonth,
  isDateInPreviousMonth,
  isDateToday,
  isDateInCurrentWeek,
  isDateInCustomRange,
} from '@/lib/dateUtils';
import { Colors, IconSizes, LayoutTokens, Spacing, Typography } from '@/constants/theme';

const CATEGORIES: ('All' | ExpenseCategory)[] = ['All', ...EXPENSE_CATEGORIES];
const PERIODS = ['All Time', 'This Month', 'Last Month', 'This Week', 'Today', 'Custom Range'];

export default function ExpensesScreen() {
  const { siteId, period, status } = useLocalSearchParams<{
    siteId?: string;
    period?: string;
    status?: string;
  }>();

  return <SiteExpensesScreen initialSiteId={siteId} period={period} status={status} />;
}

function SiteExpensesScreen({ initialSiteId, period, status }: { initialSiteId?: string; period?: string; status?: string }) {
  const { sites, loading: sitesLoading, error: sitesError } = useSites();
  const activeSiteIds = useMemo(() => new Set(sites.map((s) => s.id)), [sites]);
  const [prevInitialSiteId, setPrevInitialSiteId] = useState(initialSiteId);
  const [selectedSiteId, setSelectedSiteId] = useState<string>(initialSiteId || 'all');
  if (initialSiteId !== prevInitialSiteId) {
    setPrevInitialSiteId(initialSiteId);
    setSelectedSiteId(initialSiteId || 'all');
  }
  const effectiveSelectedSiteId =
    selectedSiteId !== 'all' && !initialSiteId && !sitesLoading && !sitesError && !activeSiteIds.has(selectedSiteId)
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
  const [selectedPeriod, setSelectedPeriod] = useState<string>(() => {
    if (period && PERIODS.includes(period)) return period;
    return 'All Time';
  });

  if (period !== prevPeriod) {
    setPrevPeriod(period);
    if (period && PERIODS.includes(period)) {
      setSelectedPeriod(period);
    }
  }

  const [prevStatus, setPrevStatus] = useState(status);
  const [selectedPaymentStatus, setSelectedPaymentStatus] = useState<'All' | PaymentStatus>(() => {
    if (status === 'Pending' || status === 'Paid') return status;
    return 'All';
  });

  if (status !== prevStatus) {
    setPrevStatus(status);
    if (status === 'Pending' || status === 'Paid') {
      setSelectedPaymentStatus(status);
    }
  }

  const [customStartDate, setCustomStartDate] = useState<Date>(new Date(new Date().setHours(0, 0, 0, 0)));
  const [customEndDate, setCustomEndDate] = useState<Date>(new Date());

  // Card action states
  const [expenseToDelete, setExpenseToDelete] = useState<ExpenseItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteSuccess, setShowDeleteSuccess] = useState(false);
  const [deletedExpenseTitle, setDeletedExpenseTitle] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleEditExpense = useCallback((expense: ExpenseItem) => {
    safePush(router, { pathname: '/(app)/expenses/edit', params: { id: expense.id } });
  }, []);

  const expenseKeyExtractor = useCallback((item: ExpenseItem) => item.id, []);

  const handleDeleteExpensePress = useCallback((expense: ExpenseItem) => {
    setExpenseToDelete(expense);
  }, []);

  const deletingRef = useRef(false);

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
      const msg = err instanceof Error ? err.message : 'Failed to delete expense.';
      setDeleteError(msg);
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

  // Map to ExpenseItem for the existing UI components, excluding soft-deleted sites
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

  // Derived state (filtering)
  const filteredExpenses = useMemo(() => {
    return mappedExpenses.filter((e) => {
      const matchCategory = selectedCategory === 'All' || e.category === selectedCategory;
      const matchPaymentStatus = selectedPaymentStatus === 'All' || e.paymentStatus === selectedPaymentStatus;
      const matchSiteParam = !siteId || e.siteId === siteId;

      const query = searchQuery.toLowerCase().trim();
      const matchSearch = !query ||
        (e.title && e.title.toLowerCase().includes(query)) ||
        (e.siteName && e.siteName.toLowerCase().includes(query)) ||
        (e.vendor && e.vendor.toLowerCase().includes(query)) ||
        (e.category && e.category.toLowerCase().includes(query)) ||
        (e.reference && e.reference.toLowerCase().includes(query)) ||
        (e.notes && e.notes.toLowerCase().includes(query));

      // Period filter with timezone-accurate date utilities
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
  }, [mappedExpenses, selectedCategory, selectedPaymentStatus, siteId, searchQuery, selectedPeriod, customStartDate, customEndDate]);

  // Derived state (stats) — prefer full-dataset server summary when paginated; never compute complete totals from a truncated offline cache
  const stats = useMemo(() => {
    if (summaryStats) {
      return summaryStats;
    }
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

  const renderExpense = ({ item }: { item: ExpenseItem }) => (
    <ExpenseCard
      expense={item}
      onPress={() => safePush(router, `/(app)/expenses/${item.id}`)}
      onEdit={() => handleEditExpense(item)}
      onDelete={() => handleDeleteExpensePress(item)}
    />
  );

  const renderHeader = () => {
    if (loading || error) return null;

    return (
      <View style={styles.listHeaderContainer}>
        {isPartialCache && !summaryStats && (
          <Text style={{ color: Colors.light.textMuted, fontSize: 12, marginBottom: Spacing.xs }}>
            Showing partial offline cache (latest 500 records). Connect to refresh complete totals.
          </Text>
        )}
        {!siteId && !(isPartialCache && !summaryStats) && (
          <ExpenseSummaryCard
            {...stats}
            isThisMonthSelected={selectedPeriod === 'This Month'}
            isPendingSelected={selectedPaymentStatus === 'Pending'}
            onPressThisMonth={() => setSelectedPeriod((prev) => (prev === 'This Month' ? 'All Time' : 'This Month'))}
            onPressPending={() => setSelectedPaymentStatus((prev) => (prev === 'Pending' ? 'All' : 'Pending'))}
            onPressTotal={() => {
              setSelectedPeriod('All Time');
              setSelectedPaymentStatus('All');
              setSelectedCategory('All');
              setSearchQuery('');
            }}
          />
        )}
      </View>
    );
  };

  return (
    <ScreenWrapper>
      {/* Header */}
      <ScreenHeader
        title="Expenses"
        subtitle={siteId ? "Project expenses" : "All site expenses"}
        showBack
        showSearch
      />

      {!initialSiteId && (
        <View style={{ paddingHorizontal: Spacing.md, paddingTop: Spacing.sm }}>
          <SiteSelectorBar
            sites={sites}
            selectedSiteId={effectiveSelectedSiteId}
            onSelectSite={setSelectedSiteId}
            allowAll={true}
            allLabel="All Sites"
          />
        </View>
      )}

      <View style={styles.searchSection}>
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search expenses..."
          onClear={() => setSearchQuery('')}
          style={styles.searchBar}
        />
        <View style={styles.filterWrapper}>
          <ExpenseFilter
            categories={CATEGORIES}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            periods={PERIODS}
            selectedPeriod={selectedPeriod}
            onSelectPeriod={setSelectedPeriod}
          />
        </View>

        {selectedPeriod === 'Custom Range' && (
          <View style={styles.dateRangeContainer}>
            <View style={styles.dateInputWrapper}>
              <DateField value={customStartDate} onChange={(d) => setCustomStartDate(d)} />
            </View>
            <View style={styles.dateInputWrapper}>
              <DateField value={customEndDate} onChange={(d) => setCustomEndDate(d)} />
            </View>
          </View>
        )}
      </View>

      {loading && !refreshing && expenses.length === 0 ? (
        <ExpensesListSkeleton count={4} />
      ) : error && expenses.length === 0 ? (
        (() => {
          const parsed = parseAppError(error);
          if (parsed.isNetworkError || isOffline) {
            return <NoInternetScreen onRetry={refetch} />;
          }
          return (
            <View style={styles.centerContainer}>
              <ErrorState
                title={parsed.title}
                message={parsed.message}
                onRetry={refetch}
              />
            </View>
          );
        })()
      ) : (
        <>
          <OfflineIndicator
            lastUpdated={lastUpdated}
            onRetry={onRefresh}
            style={{ marginHorizontal: Spacing.md, marginBottom: Spacing.sm }}
          />
          <FlatList
            data={filteredExpenses}
            keyExtractor={expenseKeyExtractor}
            renderItem={renderExpense}
            initialNumToRender={10}
            maxToRenderPerBatch={10}
            windowSize={7}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            removeClippedSubviews={Platform.OS === 'android'}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={renderHeader}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={Colors.light.primary}
                colors={[Colors.light.primary]}
              />
            }
            onEndReached={() => {
              if (hasMore && !loadingMore && !loadMoreError) {
                void loadMore();
              }
            }}
            onEndReachedThreshold={0.4}
            ListFooterComponent={
              loadingMore ? (
                <View style={{ paddingVertical: Spacing.md, alignItems: 'center' }}>
                  <ActivityIndicator size="small" color={Colors.light.primary} />
                </View>
              ) : loadMoreError ? (
                <View style={{ paddingVertical: Spacing.md, alignItems: 'center', gap: Spacing.sm }}>
                  <Text style={{ ...Typography.secondary, color: Colors.light.error }}>{loadMoreError}</Text>
                  <AppButton
                    title="Retry"
                    variant="secondary"
                    size="compact"
                    onPress={() => void loadMore()}
                    accessibilityLabel="Retry loading more expenses"
                  />
                </View>
              ) : undefined
            }
            ListEmptyComponent={() => {
              const hasSearch = Boolean(searchQuery.trim() || debouncedSearchQuery.trim());
              const hasFilters =
                selectedPeriod !== 'All Time' ||
                selectedCategory !== 'All' ||
                selectedPaymentStatus !== 'All';
              const isFiltered = hasSearch || hasFilters;

              return (
                <View style={styles.emptyContainer}>
                  <EmptyState
                    icon={<IndianRupee size={48} color={Colors.light.textMuted} />}
                    title={
                      hasSearch
                        ? 'No matching expenses found'
                        : hasFilters
                          ? 'No expenses match the selected filters'
                          : 'No expenses found'
                    }
                    description={
                      hasSearch
                        ? 'Try a different search or reset your filters.'
                        : hasFilters
                          ? 'Clear filters to view all expenses.'
                          : siteId
                            ? 'Record an expense for this site.'
                            : 'No expenses recorded across your sites yet.'
                    }
                    actionLabel={isFiltered ? 'Reset Filters' : undefined}
                    onAction={
                      isFiltered
                        ? () => {
                            setSearchQuery('');
                            setSelectedPeriod('All Time');
                            setSelectedCategory('All');
                            setSelectedPaymentStatus('All');
                          }
                        : undefined
                    }
                  />
                </View>
              );
            }}
          />
        </>
      )}

      {!isSiteReadOnly && (
        <BottomActionBar>
          <AppButton
            title="Add Expense"
            onPress={() =>
              safePush(
                router,
                { pathname: '/(app)/expenses/add', params: siteId ? { siteId } : {} }
              )
            }
            icon={<AppIcon name="add" size={IconSizes.sm} tone="onPrimary" />}
            style={{ flex: 1 }}
          />
        </BottomActionBar>
      )}

      {/* Confirm Delete Dialog */}
      <ConfirmDeleteDialog
        visible={!!expenseToDelete}
        title="Delete Expense?"
        message={
          expenseToDelete
            ? `Are you sure you want to delete "${expenseToDelete.title}"? This expense record will be permanently removed.`
            : ''
        }
        confirmText="Delete Expense"
        loading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!isDeleting) setExpenseToDelete(null);
        }}
      />

      {/* Delete Success Dialog */}
      <SuccessDialog
        visible={showDeleteSuccess}
        title="Expense Deleted"
        message={`"${deletedExpenseTitle || 'Expense'}" has been successfully removed.`}
        buttonText="Done"
        onClose={() => setShowDeleteSuccess(false)}
      />

      {/* Delete Error Dialog */}
      <ErrorDialog
        visible={!!deleteError}
        title="Delete Failed"
        message={deleteError ?? 'An unexpected error occurred while deleting expense.'}
        onClose={() => setDeleteError(null)}
      />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  searchSection: {
    backgroundColor: Colors.light.background,
    paddingTop: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  searchBar: {
    marginHorizontal: LayoutTokens.screenHorizontal,
    marginBottom: Spacing.smd,
  },
  filterWrapper: {
    marginBottom: Spacing.sm,
  },
  dateRangeContainer: {
    flexDirection: 'row',
    gap: Spacing.smd,
    marginHorizontal: LayoutTokens.screenHorizontal,
    marginBottom: Spacing.smd,
  },
  dateInputWrapper: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
  },
  emptyContainer: {
    paddingVertical: Spacing['2xl'],
  },
  listContent: {
    paddingBottom: Spacing.xl,
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.md,
  },
  listHeaderContainer: {
    marginBottom: Spacing.sm,
  },
});
