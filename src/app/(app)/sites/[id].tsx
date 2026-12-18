import React, { useState, useMemo, useCallback } from 'react';
import { View, ScrollView } from 'react-native';
import Animated from 'react-native-reanimated';
import { useLocalSearchParams, router, usePathname, useNavigation } from 'expo-router';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes, TabTokens } from '@/constants/theme';

import { useSiteDetails } from '@/hooks/useSites';
import { useSiteLabor } from '@/hooks/useSiteLabor';
import { useSiteAccounts } from '@/hooks/useSiteAccounts';
import { useSiteLabourState } from '@/hooks/useSiteLabourState';
import { useSiteActions } from '@/hooks/useSiteActions';
import { useSiteDetailsPager, type SiteTab } from '@/hooks/useSiteDetailsPager';
import { useSiteAccountEntryActions } from '@/hooks/useSiteAccountEntryActions';

import { parseBudgetInput } from '@/services/sites';
import { calculateBudgetSummary } from '@/lib/finance';
import { getTodayLocalDateStr } from '@/lib/dateUtils';
import { navigateBack, safePush, type StackNavigationLike } from '@/lib/navigationHistory';
import { parseAppError } from '@/lib/errorHandler';
import { stepSiteDate, computeDailySpendMetrics } from '@/lib/siteDetailsCalculations';

import { SiteOverviewTab } from '@/components/sites/details/SiteOverviewTab';
import { SiteLabourTab } from '@/components/sites/details/SiteLabourTab';
import { SiteAccountsTab, type AccountsSubTab } from '@/components/sites/details/SiteAccountsTab';
import { SiteDetailsModalsSection } from '@/components/sites/details/SiteDetailsModalsSection';

import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { EntityActionMenu } from '@/components/actions/EntityActionMenu';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { SiteDetailsSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { AppTabs } from '@/components/ui/AppTabs';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { Button } from '@/components/ui/Button';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { useTheme } from '@/hooks/use-theme';

const SITE_TAB_KEYS: readonly SiteTab[] = ['overview', 'accounts', 'labor'];

const SITE_TABS = [
  {
    key: 'overview' as const,
    label: 'Overview',
    icon: (active: boolean) => (
      <AppIcon name="tabOverview" size={TabTokens.iconSize} tone={active ? 'brand' : 'secondary'} />
    ),
  },
  {
    key: 'accounts' as const,
    label: 'Accounts',
    icon: (active: boolean) => (
      <AppIcon name="tabAccounts" size={TabTokens.iconSize} tone={active ? 'brand' : 'secondary'} />
    ),
  },
  {
    key: 'labor' as const,
    label: 'Labour',
    icon: (active: boolean) => (
      <AppIcon name="tabLabour" size={TabTokens.iconSize} tone={active ? 'brand' : 'secondary'} />
    ),
  },
];

export default function SiteDetailsScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const pathname = usePathname();
  const navigation = useNavigation();
  const theme = useTheme();

  const [activeTab, setActiveTab] = useState<SiteTab>('overview');
  const [accountsSubTab, setAccountsSubTab] = useState<AccountsSubTab>('all');
  const [weeklyExportSheetVisible, setWeeklyExportSheetVisible] = useState(false);
  const [canExportWeekly, setCanExportWeekly] = useState(false);
  const [hasVisitedLaborTab, setHasVisitedLaborTab] = useState(false);
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);

  const { site, loading, error, isOffline, lastUpdated, refetch: refetchSite } = useSiteDetails(id);
  const siteAccounts = useSiteAccounts(id);
  const {
    labor,
    history: laborHistory,
    historyLoading: laborHistoryLoading,
    loading: laborLoading,
    refetch: refetchLabor,
    addLabor,
    editLabor,
    deleteLabor,
    getRecentRates,
    selectedDate,
    setSelectedDate,
  } = useSiteLabor(id, undefined, {
    enabled: hasVisitedLaborTab || activeTab === 'labor' || activeTab === 'accounts',
  });

  const budgetSummary = useMemo(() => {
    if (!site || !siteAccounts.summary) return null;
    const parsedBudget = site.budget ? parseBudgetInput(site.budget) : 0;
    const { materials, labour, expenses } = siteAccounts.summary.cashOutflows;
    return calculateBudgetSummary(parsedBudget || 0, materials, labour, expenses);
  }, [site, siteAccounts.summary]);

  const budgetLoading = loading || (siteAccounts.loading && !siteAccounts.summary);

  const refetchBudget = useCallback(async () => {
    await Promise.all([refetchSite(), siteAccounts.refetch()]);
  }, [refetchSite, siteAccounts]);

  const labourState = useSiteLabourState({
    siteId: id,
    siteName: site?.name,
    labor,
    history: laborHistory,
    selectedDate,
    getRecentRates,
    addLabor,
    editLabor,
    deleteLabor,
    refetchLabor,
    refetchBudget,
  });

  const siteActions = useSiteActions({
    site,
    from,
    pathname,
    refetchSite,
    navigation: navigation as unknown as StackNavigationLike,
  });

  const accountEntryActions = useSiteAccountEntryActions({
    site,
    settlements: siteAccounts.settlements,
    allocatedAdvanceIds: siteAccounts.allocatedAdvanceIds,
    selectedDate,
    setSelectedDate,
    labor,
    laborLoading,
    setIsEditingAttendance: labourState.setIsEditingAttendance,
    onOpenLabourModal: labourState.handleOpenLabourModal,
  });

  const handleVisitLaborTab = useCallback(() => setHasVisitedLaborTab(true), []);
  const handleResetOnSiteChange = useCallback(() => {
    setAccountsSubTab('all');
    setWeeklyExportSheetVisible(false);
    setHasVisitedLaborTab(false);
  }, []);

  const {
    pagerWidth,
    pagerRef,
    scrollProgress,
    scrollHandler,
    handleSelectTab,
    handlePagerLayout,
    syncTabFromOffset,
  } = useSiteDetailsPager({
    siteId: id,
    tabKeys: SITE_TAB_KEYS,
    activeTab,
    setActiveTab,
    onVisitLaborTab: handleVisitLaborTab,
    onResetOnSiteChange: handleResetOnSiteChange,
  });

  const dailyMetrics = useMemo(
    () =>
      computeDailySpendMetrics({
        labor,
        selectedDateMaterials: [],
        selectedDateExpenses: [],
        editingMaterialId: null,
        matQuantity: '',
        matUnitPrice: '',
        editingExpenseId: null,
        expAmount: '',
      }),
    [labor],
  );

  const changeDate = (days: number) => {
    const nextDate = stepSiteDate(selectedDate, days, getTodayLocalDateStr());
    if (nextDate !== selectedDate) {
      setSelectedDate(nextDate);
      labourState.setIsEditingAttendance(false);
    }
  };

  const handleBack = useCallback(() => {
    navigateBack(
      router,
      pathname,
      from === 'home' ? '/(app)' : '/(app)/sites',
      navigation as unknown as StackNavigationLike,
    );
  }, [from, pathname, navigation]);

  if (siteActions.isDeleted) {
    if (siteActions.showDeleteSuccess) {
      return (
        <ScreenWrapper>
          <SuccessDialog
            visible={siteActions.showDeleteSuccess}
            title="Site Deleted"
            message={`"${siteActions.deletedSiteName || 'Site'}" has been removed from active projects.`}
            buttonText="Done"
            onClose={siteActions.handleDeleteSuccessClose}
          />
        </ScreenWrapper>
      );
    }
    if (!site) {
      return <ScreenWrapper>{null}</ScreenWrapper>;
    }
  }

  const renderTabBar = () => (
    <AppTabs
      tabs={SITE_TABS}
      activeKey={activeTab}
      onSelect={handleSelectTab}
      scrollProgress={scrollProgress}
      variant="equal"
    />
  );

  if (loading && !site) {
    return (
      <ScreenWrapper>
        <ScreenHeader title="Site Details" showBack onBack={handleBack} />
        {renderTabBar()}
        <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="px-screen-x pt-md pb-xl">
          <SiteDetailsSkeleton activeTab={activeTab} />
        </ScrollView>
      </ScreenWrapper>
    );
  }

  if (!site || error) {
    if (!site && (isOffline || (error && parseAppError(error).isNetworkError))) {
      return (
        <ScreenWrapper>
          <ScreenHeader title="Offline" showBack onBack={handleBack} />
          <NoInternetScreen onRetry={refetchSite} />
        </ScreenWrapper>
      );
    }
    const parsed = error
      ? parseAppError(error)
      : { title: 'Site not found', message: 'The requested site could not be found.' };
    return (
      <ScreenWrapper>
        <ScreenHeader title={parsed.title} showBack onBack={handleBack} />
        <View className="flex-1 p-xl justify-center">
          <ErrorState title={parsed.title} message={parsed.message} onRetry={refetchSite} retryLabel="Retry" />
        </View>
      </ScreenWrapper>
    );
  }

  return (
    <ScreenWrapper>
      <ScreenHeader
        title={site.name}
        subtitle={
          site.status === 'Completed'
            ? `Completed • ${site.type} • ${site.location}`
            : `${site.type} • ${site.location}`
        }
        showBack
        onBack={handleBack}
        actionButton={
          <EntityActionMenu
            title={site.name}
            subtitle={`${site.type} • ${site.location}`}
            triggerIconColor={theme.brand}
            onEdit={() => safePush(router, { pathname: '/(app)/sites/edit', params: { id: site.id } })}
            onDelete={() => siteActions.setShowConfirmDelete(true)}
            editLabel="Edit Site"
            deleteLabel="Delete Site"
            customActions={[
              site.status === 'Completed'
                ? {
                    key: 'reopen',
                    label: 'Reopen Site (Active)',
                    icon: <AppIcon name="reopen" size={IconSizes.sm} tone="brand" />,
                    onPress: () => siteActions.handleToggleSiteStatus('In Progress'),
                  }
                : {
                    key: 'complete',
                    label: 'Mark as Completed',
                    icon: <AppIcon name="success" size={IconSizes.sm} tone="success" />,
                    onPress: () => siteActions.setShowCompleteConfirm(true),
                  },
            ]}
          />
        }
      />

      <View className="px-screen-x pt-sm">
        <OfflineIndicator
          lastUpdated={lastUpdated}
          onRetry={refetchSite}
        />
      </View>

      {renderTabBar()}

      <View className="flex-1" onLayout={handlePagerLayout}>
        <Animated.ScrollView
          ref={pagerRef}
          horizontal
          pagingEnabled
          bounces={false}
          directionalLockEnabled
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScroll={scrollHandler}
          onMomentumScrollEnd={(e) => syncTabFromOffset(e.nativeEvent.contentOffset.x)}
          onScrollEndDrag={(e) => {
            const vx = e.nativeEvent.velocity?.x ?? 0;
            if (Math.abs(vx) < 0.05) {
              syncTabFromOffset(e.nativeEvent.contentOffset.x);
            }
          }}
          className="flex-1"
          contentContainerClassName="grow"
        >
          <ScrollView
            style={{ width: pagerWidth }}
            showsVerticalScrollIndicator={false}
            contentContainerClassName="px-screen-x pt-md pb-xl"
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            <SiteOverviewTab
              site={site}
              budgetSummary={budgetSummary}
              budgetLoading={budgetLoading}
              uploadingCover={siteActions.uploadingCover}
              isUpdatingStatus={siteActions.isUpdatingStatus}
              onReopenSite={() => siteActions.handleToggleSiteStatus('In Progress')}
              onOpenPhotoPreview={() => siteActions.setPhotoPreviewVisible(true)}
              onOpenPhotoSheet={() => siteActions.setPhotoSheetVisible(true)}
              onSelectTab={handleSelectTab}
            />
          </ScrollView>

          <View className="flex-1" style={{ width: pagerWidth }}>
            <SiteAccountsTab
              siteId={site.id}
              siteName={site.name}
              siteLocation={site.location}
              isSiteReadOnly={site.status === 'Completed'}
              subTab={accountsSubTab}
              onSubTabChange={setAccountsSubTab}
              cachedLaborHistory={laborHistory}
              weeklyExportSheetVisible={weeklyExportSheetVisible}
              onCloseWeeklyExportSheet={() => setWeeklyExportSheetVisible(false)}
              onWeeklyExportAvailabilityChange={setCanExportWeekly}
              settlements={siteAccounts.settlements}
              allocatedAdvanceIds={siteAccounts.allocatedAdvanceIds}
              summary={siteAccounts.summary}
              budgetSummary={budgetSummary}
              filteredSummary={siteAccounts.filteredSummary}
              hasActiveFilters={siteAccounts.hasActiveFilters}
              searchQuery={siteAccounts.searchQuery}
              filters={siteAccounts.filters}
              entries={siteAccounts.entries}
              allEntries={siteAccounts.allEntries}
              filteredEntries={siteAccounts.filteredEntries}
              totalEntriesCount={siteAccounts.totalEntriesCount}
              allEntriesCount={siteAccounts.allEntriesCount}
              hasMore={siteAccounts.hasMore}
              onFetchExportEntries={siteAccounts.fetchExportEntries}
              loading={siteAccounts.loading}
              refreshing={siteAccounts.refreshing}
              error={siteAccounts.error}
              isCached={siteAccounts.isCached}
              cachedAt={siteAccounts.cachedAt}
              onSearchQueryChange={siteAccounts.setSearchQuery}
              onApplyFilters={siteAccounts.applyFacetFilters}
              onResetFilters={siteAccounts.resetFilters}
              onRefresh={() => void siteAccounts.refresh()}
              onLoadMore={siteAccounts.loadMore}
              onRetry={() => void siteAccounts.refetch()}
              onAddExpense={() =>
                accountEntryActions.setExpenseModalState({ visible: true, mode: 'create' })
              }
              onEditEntry={accountEntryActions.handleEditEntry}
              onRequestDeleteEntry={accountEntryActions.handleRequestDeleteEntry}
              onReverseSettlement={accountEntryActions.setSettlementToReverse}
            />
            {accountsSubTab === 'all' && site.status !== 'Completed' && (
              <BottomActionBar>
                <Button
                  title="Receive Money"
                  variant="outline"
                  onPress={() =>
                    accountEntryActions.setReceiptModalState({ visible: true, mode: 'create' })
                  }
                  icon={<AppIcon name="cashIn" size={IconSizes.sm} tone="success" />}
                  className="flex-1 bg-success-bg border-success"
                  textClassName="text-success"
                />
                <Button
                  title="Add Expense"
                  variant="destructive"
                  onPress={() =>
                    accountEntryActions.setExpenseModalState({ visible: true, mode: 'create' })
                  }
                  icon={<AppIcon name="cashOut" size={IconSizes.sm} tone="onPrimary" />}
                  className="flex-1"
                />
              </BottomActionBar>
            )}
            {accountsSubTab === 'weekly' && (
              <BottomActionBar>
                <Button
                  title="Export Weekly Report"
                  disabled={!canExportWeekly}
                  onPress={() => setWeeklyExportSheetVisible(true)}
                  icon={<AppIcon name="exportPdf" size={IconSizes.sm} tone="onPrimary" />}
                  className="flex-1"
                />
              </BottomActionBar>
            )}
          </View>

          <View className="flex-1" style={{ width: pagerWidth }}>
            <ScrollView
              className="flex-1"
              showsVerticalScrollIndicator={false}
              contentContainerClassName="px-screen-x pt-md pb-xl"
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
            >
              <SiteLabourTab
                selectedDate={selectedDate}
                labor={labor}
                laborLoading={laborLoading}
                history={laborHistory}
                historyLoading={laborHistoryLoading}
                isSiteReadOnly={site.status === 'Completed'}
                cachedRecentRates={labourState.cachedRecentRates}
                todayWorkersCount={dailyMetrics.todayWorkersCount}
                todayLaborCost={dailyMetrics.todayLaborCost}
                onChangeDate={changeDate}
                onSelectDate={(d) => {
                  setSelectedDate(d);
                  labourState.setIsEditingAttendance(false);
                }}
                onOpenDatePicker={() => setShowDatePickerModal(true)}
                onOpenAddModal={() => labourState.handleOpenLabourModal()}
                onRequestDeleteLabor={labourState.setLaborToDelete}
              />
            </ScrollView>
            {site.status !== 'Completed' && (
              <BottomActionBar>
                <Button
                  title="Add Attendance"
                  onPress={() => labourState.handleOpenLabourModal()}
                  icon={<AppIcon name="add" size={IconSizes.sm} tone="onPrimary" />}
                  className="flex-1"
                />
              </BottomActionBar>
            )}
          </View>
        </Animated.ScrollView>
      </View>

      <SiteDetailsModalsSection
        site={site}
        selectedDate={selectedDate}
        onSelectDate={(d) => {
          setSelectedDate(d);
          labourState.setIsEditingAttendance(false);
        }}
        showDatePickerModal={showDatePickerModal}
        onCloseDatePicker={() => setShowDatePickerModal(false)}
        labourState={labourState}
        siteActions={siteActions}
        expenseModalState={accountEntryActions.expenseModalState}
        onCloseExpenseModal={() =>
          accountEntryActions.setExpenseModalState((prev) => ({
            ...prev,
            visible: false,
            entryId: undefined,
          }))
        }
        receiptModalState={accountEntryActions.receiptModalState}
        onCloseReceiptModal={() =>
          accountEntryActions.setReceiptModalState((prev) => ({
            ...prev,
            visible: false,
            entryId: undefined,
          }))
        }
        accountEntryToDelete={accountEntryActions.accountEntryToDelete}
        onClearAccountEntryToDelete={() => accountEntryActions.setAccountEntryToDelete(null)}
        onDeleteAccountEntry={siteAccounts.deleteEntry}
        settlementToReverse={accountEntryActions.settlementToReverse}
        onClearSettlementToReverse={() => accountEntryActions.setSettlementToReverse(null)}
        refetchBudget={refetchBudget}
        refetchLabor={refetchLabor}
      />
    </ScreenWrapper>
  );
}
