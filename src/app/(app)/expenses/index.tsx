import React, { useCallback } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  RefreshControl,
  Platform,
  Text,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { AppIcon } from '@/components/ui/AppIcon';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { ExpenseItem } from '@/types/dashboard';
import { ExpenseSummaryCard } from '@/components/expenses/ExpenseSummaryCard';
import { ExpenseFilter } from '@/components/expenses/ExpenseFilter';
import { ExpenseCard } from '@/components/expenses/ExpenseCard';
import { ExpensesEmptyState } from '@/components/expenses/ExpensesEmptyState';
import {
  EXPENSE_FILTER_CATEGORIES,
  EXPENSE_FILTER_PERIODS,
  useExpensesScreen,
} from '@/hooks/expenses/useExpensesScreen';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { DateField } from '@/components/ui/DateField';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { SearchBar } from '@/components/ui/SearchBar';
import { ExpenseCardSkeleton, ExpensesListSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { AppButton } from '@/components/ui/Button';
import { parseAppError } from '@/lib/errorHandler';
import { Colors, IconSizes, LayoutTokens, Spacing, Typography } from '@/constants/theme';

export default function ExpensesScreen() {
  const { siteId, period, status } = useLocalSearchParams<{
    siteId?: string;
    period?: string;
    status?: string;
  }>();

  return <SiteExpensesScreen initialSiteId={siteId} period={period} status={status} />;
}

function SiteExpensesScreen({
  initialSiteId,
  period,
  status,
}: {
  initialSiteId?: string;
  period?: string;
  status?: string;
}) {
  const state = useExpensesScreen({ initialSiteId, period, status });
  const expenseKeyExtractor = useCallback((item: ExpenseItem) => item.id, []);

  const renderExpense = useCallback(
    ({ item }: { item: ExpenseItem }) => (
      <ExpenseCard
        expense={item}
        onPress={() => safePush(router, `/(app)/expenses/${item.id}`)}
        onEdit={() => state.handleEditExpense(item)}
        onDelete={() => state.handleDeleteExpensePress(item)}
      />
    ),
    [state],
  );

  const renderHeader = () => {
    if (state.loading || state.error) return null;

    return (
      <View style={styles.listHeaderContainer}>
        {state.isPartialCache && !state.summaryStats && (
          <Text style={{ color: Colors.light.textMuted, fontSize: 12, marginBottom: Spacing.xs }}>
            Showing partial offline cache (latest 500 records). Connect to refresh complete totals.
          </Text>
        )}
        {!state.siteId && !(state.isPartialCache && !state.summaryStats) && (
          <ExpenseSummaryCard
            {...state.stats}
            isThisMonthSelected={state.selectedPeriod === 'This Month'}
            isPendingSelected={state.selectedPaymentStatus === 'Pending'}
            onPressThisMonth={() =>
              state.setSelectedPeriod((prev) => (prev === 'This Month' ? 'All Time' : 'This Month'))
            }
            onPressPending={() =>
              state.setSelectedPaymentStatus((prev) => (prev === 'Pending' ? 'All' : 'Pending'))
            }
            onPressTotal={state.resetAllFilters}
          />
        )}
      </View>
    );
  };

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Expenses"
        subtitle={state.siteId ? 'Project expenses' : 'All site expenses'}
        showBack
        showSearch
      />

      {!initialSiteId && (
        <View style={{ paddingHorizontal: Spacing.md, paddingTop: Spacing.sm }}>
          <SiteSelectorBar
            sites={state.sites}
            selectedSiteId={state.effectiveSelectedSiteId}
            onSelectSite={state.setSelectedSiteId}
            allowAll={true}
            allLabel="All Sites"
          />
        </View>
      )}

      <View style={styles.searchSection}>
        <SearchBar
          value={state.searchQuery}
          onChangeText={state.setSearchQuery}
          placeholder="Search expenses..."
          onClear={() => state.setSearchQuery('')}
          style={styles.searchBar}
        />
        <View style={styles.filterWrapper}>
          <ExpenseFilter
            categories={EXPENSE_FILTER_CATEGORIES}
            selectedCategory={state.selectedCategory}
            onSelectCategory={state.setSelectedCategory}
            periods={EXPENSE_FILTER_PERIODS}
            selectedPeriod={state.selectedPeriod}
            onSelectPeriod={state.setSelectedPeriod}
          />
        </View>

        {state.selectedPeriod === 'Custom Range' && (
          <View style={styles.dateRangeContainer}>
            <View style={styles.dateInputWrapper}>
              <DateField value={state.customStartDate} onChange={state.setCustomStartDate} />
            </View>
            <View style={styles.dateInputWrapper}>
              <DateField value={state.customEndDate} onChange={state.setCustomEndDate} />
            </View>
          </View>
        )}
      </View>

      {state.loading && !state.refreshing && state.expenses.length === 0 ? (
        <ExpensesListSkeleton count={4} />
      ) : state.error && state.expenses.length === 0 ? (
        (() => {
          const parsed = parseAppError(state.error);
          if (parsed.isNetworkError || state.isOffline) {
            return <NoInternetScreen onRetry={state.refetch} />;
          }
          return (
            <View style={styles.centerContainer}>
              <ErrorState title={parsed.title} message={parsed.message} onRetry={state.refetch} />
            </View>
          );
        })()
      ) : (
        <>
          <OfflineIndicator
            lastUpdated={state.lastUpdated}
            onRetry={state.onRefresh}
            style={{ marginHorizontal: Spacing.md, marginBottom: Spacing.sm }}
          />
          <FlatList
            data={state.filteredExpenses}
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
                refreshing={state.refreshing}
                onRefresh={state.onRefresh}
                tintColor={Colors.light.primary}
                colors={[Colors.light.primary]}
              />
            }
            onEndReached={() => {
              if (state.hasMore && !state.loadingMore && !state.loadMoreError) {
                void state.loadMore();
              }
            }}
            onEndReachedThreshold={0.4}
            ListFooterComponent={
              state.loadingMore ? (
                <View style={{ paddingVertical: Spacing.sm, gap: Spacing.sm }}>
                  <ExpenseCardSkeleton />
                </View>
              ) : state.loadMoreError ? (
                <View style={{ paddingVertical: Spacing.md, alignItems: 'center', gap: Spacing.sm }}>
                  <Text style={{ ...Typography.secondary, color: Colors.light.error }}>
                    {state.loadMoreError}
                  </Text>
                  <AppButton
                    title="Retry"
                    variant="secondary"
                    size="compact"
                    onPress={() => void state.loadMore()}
                    accessibilityLabel="Retry loading more expenses"
                  />
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              <ExpensesEmptyState
                searchQuery={state.searchQuery}
                debouncedSearchQuery={state.debouncedSearchQuery}
                selectedPeriod={state.selectedPeriod}
                selectedCategory={state.selectedCategory}
                selectedPaymentStatus={state.selectedPaymentStatus}
                siteId={state.siteId}
                onResetFilters={state.resetAllFilters}
              />
            }
          />
        </>
      )}

      {!state.isSiteReadOnly && (
        <BottomActionBar>
          <AppButton
            title="Add Expense"
            onPress={() =>
              safePush(
                router,
                { pathname: '/(app)/expenses/add', params: state.siteId ? { siteId: state.siteId } : {} },
              )
            }
            icon={<AppIcon name="add" size={IconSizes.sm} tone="onPrimary" />}
            style={{ flex: 1 }}
          />
        </BottomActionBar>
      )}

      <ConfirmDeleteDialog
        visible={Boolean(state.expenseToDelete)}
        title="Delete Expense?"
        message={
          state.expenseToDelete
            ? `Are you sure you want to delete "${state.expenseToDelete.title}"? This expense record will be permanently removed.`
            : ''
        }
        confirmText="Delete Expense"
        loading={state.isDeleting}
        onConfirm={state.handleConfirmDelete}
        onCancel={() => {
          if (!state.isDeleting) state.setExpenseToDelete(null);
        }}
      />

      <SuccessDialog
        visible={state.showDeleteSuccess}
        title="Expense Deleted"
        message={`"${state.deletedExpenseTitle || 'Expense'}" has been successfully removed.`}
        buttonText="Done"
        onClose={() => state.setShowDeleteSuccess(false)}
      />

      <ErrorDialog
        visible={Boolean(state.deleteError)}
        title="Delete Failed"
        message={state.deleteError ?? 'An unexpected error occurred while deleting expense.'}
        onClose={() => state.setDeleteError(null)}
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
  listContent: {
    paddingBottom: Spacing.xl,
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.md,
  },
  listHeaderContainer: {
    marginBottom: Spacing.sm,
  },
});
