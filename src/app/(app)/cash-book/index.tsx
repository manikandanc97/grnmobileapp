import React, { useState, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { Plus, BookOpen, TrendingUp, TrendingDown, X } from 'lucide-react-native';

import { useCashBook, CashTransactionWithBalance } from '@/hooks/useCashBook';
import { deleteCashTransaction } from '@/services/cashBook';
import { useSites } from '@/hooks/useSites';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';

import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SearchBar } from '@/components/ui/SearchBar';
import { Button } from '@/components/ui/Button';
import { DateField } from '@/components/ui/DateField';
import { CashBookSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { AppTabs } from '@/components/ui/AppTabs';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { parseAppError } from '@/lib/errorHandler';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { CashTransactionCard } from '@/components/cashBook/CashTransactionCard';
import { CashBookSummaryCard } from '@/components/cashBook/CashBookSummaryCard';

import { Colors, LayoutTokens, Spacing, Typography, Radius, IconSizes } from '@/constants/theme';

type FilterType = 'ALL' | 'INWARD' | 'OUTWARD';

export default function CashBookScreen() {
  const params = useLocalSearchParams<{ siteId?: string; siteName?: string }>();
  const { sites } = useSites();
  const [userSiteSelection, setUserSiteSelection] = useState<{ routeSiteId?: string; siteId: string } | null>(null);
  const userSiteId = userSiteSelection && userSiteSelection.routeSiteId === params.siteId ? userSiteSelection.siteId : '';
  const setUserSiteId = useCallback(
    (siteId: string) => setUserSiteSelection({ routeSiteId: params.siteId, siteId }),
    [params.siteId],
  );

  const selectedSiteId = useMemo(() => {
    if (userSiteId) return userSiteId;
    if (params.siteId) return params.siteId;
    const firstActive = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return firstActive?.id || sites[0]?.id || '';
  }, [userSiteId, params.siteId, sites]);

  const siteId = selectedSiteId;
  const selectedSite = useMemo(
    () => sites.find((s) => s.id === siteId),
    [sites, siteId],
  );
  const displaySiteName = params.siteName || selectedSite?.name || 'Site';
  const isSiteReadOnly = selectedSite?.status === 'Completed';

  // Filter state — stored as YYYY-MM-DD strings internally
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [filterType, setFilterType] = useState<FilterType>('ALL');

  // DateField onChange adapters: component passes (Date, formattedDate)
  // We store the YYYY-MM-DD ISO string to avoid UTC drift
  const handleFromDateChange = useCallback((date: Date, _formatted: string) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    setFromDate(`${y}-${m}-${d}`);
  }, []);

  const handleToDateChange = useCallback((date: Date, _formatted: string) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    setToDate(`${y}-${m}-${d}`);
  }, []);

  // Build filters memo to avoid unnecessary refetches
  const dateRangeError = useMemo(() => {
    if (fromDate && toDate && fromDate > toDate) {
      return 'From Date cannot be after To Date.';
    }
    return null;
  }, [fromDate, toDate]);

  const filters = useMemo(() => ({
    fromDate: dateRangeError ? undefined : (fromDate || undefined),
    toDate: dateRangeError ? undefined : (toDate || undefined),
    searchQuery: searchQuery || undefined,
    transactionType: filterType === 'ALL' ? undefined : filterType,
  }), [fromDate, toDate, dateRangeError, searchQuery, filterType]);

  const {
    transactions,
    summary,
    periodSummary,
    loading,
    loadingMore,
    loadMoreError,
    hasMore,
    refreshing,
    error,
    isOffline,
    lastUpdated,
    refetch,
    onRefresh,
    loadMore,
  } = useCashBook(siteId, filters, { paginated: true, pageSize: 20 });

  // Delete flow
  const [deleteTarget, setDeleteTarget] = useState<CashTransactionWithBalance | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [deleteSuccess, setDeleteSuccess] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const hasDateFilter = Boolean(fromDate && toDate);

  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteTarget || deletingRef.current || isDeleting) return;
    deletingRef.current = true;
    setIsDeleting(true);
    try {
      await deleteCashTransaction(deleteTarget.id);
      setDeleteTarget(null);
      setDeleteSuccess(true);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete transaction.');
    } finally {
      deletingRef.current = false;
      setIsDeleting(false);
    }
  }, [deleteTarget, isDeleting]);

  const handleClearDates = useCallback(() => {
    setFromDate('');
    setToDate('');
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: CashTransactionWithBalance }) => (
      <CashTransactionCard
        transaction={item}
        showRunningBalance={true}
        onEdit={() =>
          safePush(router, {
            pathname: '/(app)/cash-book/edit',
            params: { id: item.id, siteId },
          })
        }
        onDelete={() => setDeleteTarget(item)}
      />
    ),
    [siteId],
  );

  const keyExtractor = useCallback((item: CashTransactionWithBalance) => item.id, []);

  const ListHeader = useMemo(() => {
    if (!summary) return undefined;
    return (
      <View>
        <CashBookSummaryCard
          summary={summary}
          periodSummary={periodSummary}
          hasDateFilter={hasDateFilter}
        />

        {/* Date filter row */}
        <View style={styles.dateFilterRow}>
          <View style={styles.dateFieldWrap}>
            <DateField
              value={fromDate || undefined}
              onChange={handleFromDateChange}
              placeholder="From Date"
              error={Boolean(dateRangeError)}
            />
            {Boolean(fromDate) && (
              <Pressable
                style={styles.clearDateBtn}
                onPress={() => setFromDate('')}
                hitSlop={8}
                accessibilityLabel="Clear From Date"
              >
                <X size={12} color={Colors.light.textSecondary} />
              </Pressable>
            )}
          </View>
          <View style={styles.dateFieldWrap}>
            <DateField
              value={toDate || undefined}
              onChange={handleToDateChange}
              placeholder="To Date"
              error={Boolean(dateRangeError)}
            />
            {Boolean(toDate) && (
              <Pressable
                style={styles.clearDateBtn}
                onPress={() => setToDate('')}
                hitSlop={8}
                accessibilityLabel="Clear To Date"
              >
                <X size={12} color={Colors.light.textSecondary} />
              </Pressable>
            )}
          </View>
          {(Boolean(fromDate) || Boolean(toDate)) && (
            <Pressable style={styles.clearDateBtn} onPress={handleClearDates} hitSlop={8} accessibilityLabel="Clear all dates">
              <X size={14} color={Colors.light.textSecondary} />
            </Pressable>
          )}
        </View>
        {dateRangeError ? (
          <Text style={{ color: Colors.light.error, fontSize: 12, marginTop: -4, marginBottom: 8 }}>
            {dateRangeError}
          </Text>
        ) : null}

        {/* Transaction type tabs */}
        <AppTabs
          tabs={[
            { key: 'ALL', label: 'All' },
            {
              key: 'INWARD',
              label: 'Inward',
              icon: (active) => (
                <TrendingUp
                  size={13}
                  color={active ? Colors.light.success : Colors.light.textSecondary}
                />
              ),
            },
            {
              key: 'OUTWARD',
              label: 'Outward',
              icon: (active) => (
                <TrendingDown
                  size={13}
                  color={active ? Colors.light.error : Colors.light.textSecondary}
                />
              ),
            },
          ]}
          activeKey={filterType}
          onSelect={setFilterType}
          variant="adaptive"
          style={styles.cashTabs}
        />

        {/* Results header */}
        {transactions.length > 0 && (
          <Text style={styles.resultsCount}>
            {transactions.length} transaction{transactions.length !== 1 ? 's' : ''}
          </Text>
        )}
      </View>
    );
  }, [summary, periodSummary, hasDateFilter, fromDate, toDate, dateRangeError, filterType, transactions.length, handleClearDates, handleFromDateChange, handleToDateChange]);

  if (error && transactions.length === 0 && !summary) {
    const parsed = parseAppError(error);
    if (parsed.isNetworkError || isOffline) {
      return (
        <ScreenWrapper>
          <ScreenHeader title="Cash Book" subtitle={displaySiteName} showBack />
          <NoInternetScreen onRetry={refetch} />
        </ScreenWrapper>
      );
    }
    return (
      <ScreenWrapper>
        <ScreenHeader title="Cash Book" subtitle={displaySiteName} showBack />
        <View style={styles.errorContainer}>
          <ErrorState title={parsed.title} message={parsed.message} onRetry={refetch} retryLabel="Retry" />
        </View>
      </ScreenWrapper>
    );
  }

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Accounts & Cash Book"
        subtitle={displaySiteName}
        showBack
        showSearch
      />

      {!params.siteId && (
        <View style={{ paddingHorizontal: Spacing.md, paddingTop: Spacing.sm }}>
          <SiteSelectorBar
            sites={sites}
            selectedSiteId={selectedSiteId}
            onSelectSite={setUserSiteId}
          />
        </View>
      )}

      <OfflineIndicator
        lastUpdated={lastUpdated}
        onRetry={onRefresh}
        style={{ marginHorizontal: Spacing.md, marginBottom: Spacing.sm }}
      />

      <View style={styles.searchRow}>
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search particulars…"
        />
      </View>

      {loading && transactions.length === 0 ? (
        <CashBookSkeleton count={4} />
      ) : (
        <FlatList
          data={transactions}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={7}
          ListHeaderComponent={ListHeader}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[Colors.light.brand]}
              tintColor={Colors.light.brand}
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
                <ActivityIndicator size="small" color={Colors.light.brand} />
              </View>
            ) : loadMoreError ? (
              <View style={{ paddingVertical: Spacing.md, alignItems: 'center', gap: Spacing.sm }}>
                <Text style={{ ...Typography.secondary, color: Colors.light.error }}>{loadMoreError}</Text>
                <Button
                  title="Retry"
                  variant="secondary"
                  size="compact"
                  onPress={() => void loadMore()}
                  accessibilityLabel="Retry loading more cash transactions"
                />
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyState
              title={
                searchQuery.trim()
                  ? 'No matching transactions found'
                  : hasDateFilter || filterType !== 'ALL'
                    ? 'No transactions match the selected filters'
                    : 'No Transactions'
              }
              description={
                searchQuery.trim()
                  ? 'Try a different search or clear your filters.'
                  : hasDateFilter || filterType !== 'ALL'
                    ? 'Clear filters to view all cash transactions.'
                    : 'No cash transactions recorded yet.'
              }
              actionLabel={
                searchQuery.trim() || hasDateFilter || filterType !== 'ALL'
                  ? 'Clear Filters'
                  : undefined
              }
              onAction={
                searchQuery.trim() || hasDateFilter || filterType !== 'ALL'
                  ? () => {
                      setSearchQuery('');
                      setFilterType('ALL');
                      setFromDate('');
                      setToDate('');
                    }
                  : undefined
              }
              icon={<BookOpen size={40} color={Colors.light.textSecondary} />}
            />
          }
        />
      )}

      {Boolean(siteId) && !isSiteReadOnly && (
        <BottomActionBar aboveTabBar>
          <Button
            title="Add Transaction"
            onPress={() =>
              safePush(router, {
                pathname: '/(app)/cash-book/add',
                params: { siteId, siteName: displaySiteName },
              })
            }
            variant="primary"
            icon={<Plus size={IconSizes.sm} color={Colors.light.surface} />}
            style={{ flex: 1 }}
          />
        </BottomActionBar>
      )}

      {/* Delete confirmation */}
      <ConfirmDeleteDialog
        visible={Boolean(deleteTarget)}
        title="Delete Transaction?"
        message={
          deleteTarget
            ? `Delete "${deleteTarget.particulars}" (${deleteTarget.transaction_type === 'INWARD' ? '+' : '−'}${deleteTarget.amount})?\n\nThis will recalculate all affected balances.`
            : ''
        }
        confirmText="Delete"
        loading={isDeleting}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />

      <SuccessDialog
        visible={deleteSuccess}
        title="Transaction Deleted"
        message="The transaction has been removed and balances recalculated."
        buttonText="OK"
        onClose={() => setDeleteSuccess(false)}
      />

      <ErrorDialog
        visible={Boolean(deleteError)}
        message={deleteError || 'Failed to delete transaction.'}
        onClose={() => setDeleteError(null)}
        onRetry={handleDeleteConfirm}
      />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  errorContainer: {
    flex: 1,
    padding: Spacing.xl,
    justifyContent: 'center',
  },
  searchRow: {
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  listContent: {
    padding: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl,
  },
  dateFilterRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    alignItems: 'flex-end',
    marginBottom: Spacing.sm,
  },
  dateFieldWrap: {
    flex: 1,
  },
  clearDateBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cashTabs: {
    marginBottom: Spacing.md,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  resultsCount: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.sm,
  },
});
