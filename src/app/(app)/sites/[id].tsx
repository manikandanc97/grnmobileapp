import React, { ComponentRef, useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  View,
  ScrollView,
  useWindowDimensions,
  LayoutChangeEvent,
} from 'react-native';
import Animated, {
  useAnimatedScrollHandler,
  useSharedValue,
} from 'react-native-reanimated';
import { useLocalSearchParams, router, usePathname, useNavigation } from 'expo-router';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes, TabTokens } from '@/constants/theme';

import { useSiteDetails } from '@/hooks/useSites';
import { useSiteLabor } from '@/hooks/useSiteLabor';
import { useSiteAccounts } from '@/hooks/useSiteAccounts';
import { useSiteLabourState } from '@/hooks/useSiteLabourState';
import { useSiteActions } from '@/hooks/useSiteActions';

import { parseBudgetInput } from '@/services/sites';
import { reverseWeeklyLabourSettlement } from '@/services/weeklySalary';
import { calculateBudgetSummary, formatCurrency } from '@/lib/finance';
import { getTodayLocalDateStr } from '@/lib/dateUtils';
import type { WeeklyLabourSettlementRow } from '@/types/database';
import { navigateBack, safePush, type StackNavigationLike } from '@/lib/navigationHistory';
import { parseAppError } from '@/lib/errorHandler';
import { stepSiteDate, computeDailySpendMetrics } from '@/lib/siteDetailsCalculations';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { getLedgerEntryCapabilities } from '@/lib/siteAccountsLedger';
import { isSitePaymentEntryKind } from '@/lib/sitePaymentForm';
import { formatCompactWeekRangeLabel } from '@/lib/weeklySalaryCalculations';
import { toast } from '@/lib/toast';

import { SiteRatesModal } from '@/components/sites/details/SiteRatesModal';
import { SiteLabourModal } from '@/components/sites/details/SiteLabourModal';
import { SiteQuickExpenseModal } from '@/components/sites/details/SiteQuickExpenseModal';
import { SiteReceiptModal } from '@/components/sites/details/SiteReceiptModal';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SiteOverviewTab } from '@/components/sites/details/SiteOverviewTab';
import { SiteLabourTab } from '@/components/sites/details/SiteLabourTab';
import { SiteAccountsTab, type AccountsSubTab } from '@/components/sites/details/SiteAccountsTab';
import { SiteDetailsDialogs } from '@/components/sites/details/SiteDetailsDialogs';

import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { EntityActionMenu } from '@/components/actions/EntityActionMenu';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import {
  SiteDetailsSkeleton,
} from '@/components/skeletons/DetailAndFormSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { AppTabs } from '@/components/ui/AppTabs';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { Button } from '@/components/ui/Button';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { useTheme } from '@/hooks/use-theme';

type SiteTab = 'overview' | 'accounts' | 'labor';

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
  const { width: windowWidth } = useWindowDimensions();
  const theme = useTheme();

  const [activeTab, setActiveTab] = useState<SiteTab>('overview');
  const [accountsSubTab, setAccountsSubTab] = useState<AccountsSubTab>('all');
  const [weeklyExportSheetVisible, setWeeklyExportSheetVisible] = useState(false);
  const [canExportWeekly, setCanExportWeekly] = useState(false);
  const [hasVisitedLaborTab, setHasVisitedLaborTab] = useState(false);
  const prevSiteIdRef = useRef<string | undefined>(id);
  const [pagerWidth, setPagerWidth] = useState<number>(windowWidth);
  const pagerRef = useRef<ComponentRef<typeof Animated.ScrollView> | null>(null);
  const hasInitializedPagerRef = useRef(false);
  const pagerWidthShared = useSharedValue(windowWidth);
  const scrollProgress = useSharedValue(0);
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);
  const [expenseModalState, setExpenseModalState] = useState<{
    visible: boolean;
    mode: 'create' | 'edit';
    entryId?: string;
  }>({ visible: false, mode: 'create' });
  const [receiptModalState, setReceiptModalState] = useState<{
    visible: boolean;
    mode: 'create' | 'edit';
    entryId?: string;
  }>({ visible: false, mode: 'create' });
  const [accountEntryToDelete, setAccountEntryToDelete] = useState<UnifiedLedgerItem | null>(null);
  const [isDeletingAccountEntry, setIsDeletingAccountEntry] = useState(false);
  const [settlementToReverse, setSettlementToReverse] = useState<WeeklyLabourSettlementRow | null>(null);
  const [isReversingSettlement, setIsReversingSettlement] = useState(false);
  const pendingLabourEditRef = useRef<{ date: string; workKey?: string } | null>(null);

  const { site, loading, error, isOffline, lastUpdated, refetch: refetchSite } = useSiteDetails(id);
  const siteAccounts = useSiteAccounts(id);
  const {
    labor, history: laborHistory, historyLoading: laborHistoryLoading, loading: laborLoading, refetch: refetchLabor, addLabor, editLabor, deleteLabor, getRecentRates, selectedDate, setSelectedDate,
  } = useSiteLabor(id, undefined, { enabled: hasVisitedLaborTab || activeTab === 'labor' || activeTab === 'accounts' });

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

  const dailyMetrics = useMemo(
    () => computeDailySpendMetrics({
      labor, selectedDateMaterials: [], selectedDateExpenses: [],
      editingMaterialId: null, matQuantity: '', matUnitPrice: '', editingExpenseId: null, expAmount: '',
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

  useEffect(() => {
    const pending = pendingLabourEditRef.current;
    if (!pending) return;
    if (selectedDate !== pending.date || laborLoading) return;
    if (labor && labor.work_date !== pending.date) return;
    pendingLabourEditRef.current = null;
    labourState.handleOpenLabourModal(pending.workKey);
  }, [selectedDate, laborLoading, labor, labourState]);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      if (pagerWidthShared.value > 0) {
        scrollProgress.value = event.contentOffset.x / pagerWidthShared.value;
      }
    },
  });

  const handleSelectTab = useCallback(
    (tab: SiteTab) => {
      const nextIndex = SITE_TABS.findIndex((item) => item.key === tab);
      if (nextIndex < 0) return;
      if (tab === 'labor') {
        setHasVisitedLaborTab(true);
      }
      setActiveTab(tab);
      if (pagerWidth > 0 && pagerRef.current) {
        pagerRef.current.scrollTo({ x: nextIndex * pagerWidth, animated: true });
      } else {
        // eslint-disable-next-line react-hooks/immutability
        scrollProgress.value = nextIndex;
      }
    },
    [pagerWidth, scrollProgress],
  );

  const handlePagerLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const nextWidth = e.nativeEvent.layout.width;
      if (nextWidth <= 0) return;

      const activeIndex = Math.max(
        0,
        SITE_TABS.findIndex((item) => item.key === activeTab),
      );

      if (!hasInitializedPagerRef.current || Math.abs(nextWidth - pagerWidth) > 0.5) {
        hasInitializedPagerRef.current = true;
        setPagerWidth(nextWidth);
        // eslint-disable-next-line react-hooks/immutability
        pagerWidthShared.value = nextWidth;
        // eslint-disable-next-line react-hooks/immutability
        scrollProgress.value = activeIndex;
        requestAnimationFrame(() => {
          pagerRef.current?.scrollTo({
            x: activeIndex * nextWidth,
            animated: false,
          });
        });
      }
    },
    [activeTab, pagerWidth, pagerWidthShared, scrollProgress],
  );

  const syncTabFromOffset = useCallback(
    (offsetX: number) => {
      if (pagerWidth <= 0) return;
      const rawIndex = Math.round(offsetX / pagerWidth);
      const clampedIndex = Math.max(0, Math.min(SITE_TABS.length - 1, rawIndex));
      const nextTab = SITE_TABS[clampedIndex]?.key;
      if (nextTab) {
        if (nextTab === 'labor') {
          setHasVisitedLaborTab(true);
        }
        setActiveTab((prev) => (prev === nextTab ? prev : nextTab));
      }
    },
    [pagerWidth],
  );

  useEffect(() => {
    if (prevSiteIdRef.current !== id) {
      prevSiteIdRef.current = id;
      setActiveTab('overview');
      setAccountsSubTab('all');
      setWeeklyExportSheetVisible(false);
      setHasVisitedLaborTab(false);
      // eslint-disable-next-line react-hooks/immutability
      scrollProgress.value = 0;
      pagerRef.current?.scrollTo({ x: 0, animated: false });
    }
  }, [id, scrollProgress]);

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
              hasMore={siteAccounts.hasMore}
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
                setExpenseModalState({ visible: true, mode: 'create' })
              }
              onEditEntry={(entry) => {
                const capabilities = getLedgerEntryCapabilities(entry, {
                  isSiteReadOnly: site.status === 'Completed',
                  settlements: siteAccounts.settlements,
                  allocatedAdvanceIds: siteAccounts.allocatedAdvanceIds,
                });
                if (!capabilities.canEdit) {
                  toast.info(
                    'Read-Only Entry',
                    capabilities.readOnlyReason ?? 'This entry cannot be edited.',
                  );
                  return;
                }
                if (entry.source === 'site_labor_daily') {
                  const targetDate = entry.date || selectedDate;
                  labourState.setIsEditingAttendance(false);
                  if (
                    targetDate === selectedDate &&
                    !laborLoading &&
                    (!labor || labor.work_date === targetDate)
                  ) {
                    labourState.handleOpenLabourModal(entry.labourMeta?.workKey);
                  } else {
                    pendingLabourEditRef.current = {
                      date: targetDate,
                      workKey: entry.labourMeta?.workKey,
                    };
                    setSelectedDate(targetDate);
                  }
                  return;
                }
                if (entry.entryKind === 'labour_advance') {
                  setExpenseModalState({
                    visible: true,
                    mode: 'edit',
                    entryId: entry.sourceId,
                  });
                  return;
                }
                if (entry.entryKind === 'payment_in') {
                  setReceiptModalState({
                    visible: true,
                    mode: 'edit',
                    entryId: entry.sourceId,
                  });
                  return;
                }
                if (isSitePaymentEntryKind(entry.entryKind)) {
                  safePush(router, {
                    pathname: '/(app)/sites/site-payment',
                    params: {
                      id: entry.sourceId,
                      siteId: site.id,
                      siteName: site.name,
                      kind: entry.entryKind,
                    },
                  });
                  return;
                }
                setExpenseModalState({
                  visible: true,
                  mode: 'edit',
                  entryId: entry.sourceId,
                });
              }}
              onRequestDeleteEntry={(entry) => {
                const capabilities = getLedgerEntryCapabilities(entry, {
                  isSiteReadOnly: site.status === 'Completed',
                  settlements: siteAccounts.settlements,
                  allocatedAdvanceIds: siteAccounts.allocatedAdvanceIds,
                });
                if (!capabilities.canDelete) {
                  toast.info(
                    'Read-Only Entry',
                    capabilities.readOnlyReason ?? 'This entry cannot be deleted.',
                  );
                  return;
                }
                setAccountEntryToDelete(entry);
              }}
              onReverseSettlement={setSettlementToReverse}
            />
            {accountsSubTab === 'all' && site.status !== 'Completed' && (
              <BottomActionBar>
                <Button
                  title="Receive Money"
                  variant="outline"
                  onPress={() =>
                    setReceiptModalState({ visible: true, mode: 'create' })
                  }
                  icon={<AppIcon name="cashIn" size={IconSizes.sm} tone="success" />}
                  className="flex-1 bg-success-bg border-success"
                  textClassName="text-success"
                />
                <Button
                  title="Add Expense"
                  variant="destructive"
                  onPress={() =>
                    setExpenseModalState({ visible: true, mode: 'create' })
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

      <SiteRatesModal
        visible={labourState.showRatesModal}
        siteName={site.name}
        workerRates={labourState.workerRates}
        isSaving={labourState.isSavingRates}
        isSaveDisabled={!labourState.hasRatesChanges || !labourState.isRatesValid}
        onChangeRate={(roleKey, val) =>
          labourState.setWorkerRates((prev) => ({ ...prev, [roleKey]: val }))
        }
        onClose={labourState.handleCloseRatesModal}
        onSave={labourState.handleSaveRates}
      />

      <SiteLabourModal
        visible={labourState.showLabourModal}
        selectedDate={selectedDate}
        siteName={site.name}
        modalTrade={labourState.modalTrade}
        modalShift={labourState.modalShift}
        workerCounts={labourState.workerCounts}
        workerShiftCounts={labourState.workerShiftCounts}
        workerRates={labourState.workerRates}
        customWorkPresets={labourState.customWorkPresets}
        customWorkCounts={labourState.customWorkCounts}
        customWorkShiftCounts={labourState.customWorkShiftCounts}
        customWorkRates={labourState.customWorkRates}
        rateEditorRoleKey={labourState.rateEditorRoleKey}
        modalTotalWorkers={labourState.modalTotalWorkers}
        modalTotalWages={labourState.modalTotalWages}
        isSaving={labourState.isSavingAttendance}
        isSaveDisabled={!labourState.hasLabourChanges}
        onSelectTrade={labourState.setModalTrade}
        onSelectShift={labourState.setModalShift}
        onChangeWorkerCount={labourState.handleChangeWorkerCount}
        onToggleRateEditor={labourState.setRateEditorRoleKey}
        onChangeWorkerRate={labourState.handleChangeAnyWorkerRate}
        onAddCustomWork={labourState.handleAddCustomWork}
        onClose={labourState.handleCloseLabourModal}
        onSave={labourState.handleSaveAttendance}
      />

      <SiteQuickExpenseModal
        visible={expenseModalState.visible}
        mode={expenseModalState.mode}
        siteId={site.id}
        siteName={site.name}
        entryId={expenseModalState.entryId}
        onClose={() =>
          setExpenseModalState((prev) => ({ ...prev, visible: false, entryId: undefined }))
        }
        onSaved={async () => {
          await refetchBudget();
        }}
      />

      <SiteReceiptModal
        visible={receiptModalState.visible}
        mode={receiptModalState.mode}
        siteId={site.id}
        siteName={site.name}
        entryId={receiptModalState.entryId}
        onClose={() =>
          setReceiptModalState((prev) => ({ ...prev, visible: false, entryId: undefined }))
        }
        onSaved={async () => {
          await refetchBudget();
        }}
      />

      <ConfirmDeleteDialog
        visible={Boolean(settlementToReverse)}
        title="Delete Weekly Salary Entry?"
        message={
          settlementToReverse
            ? `Delete the ${formatCurrency(settlementToReverse.net_paid)} weekly salary entry (${formatCompactWeekRangeLabel(settlementToReverse.week_start, settlementToReverse.week_end)})? This only removes the recorded payment in the app, not an actual bank or cash transfer. Linked advance allocations and remaining salary will be restored so you can record the payment again.`
            : ''
        }
        confirmText="Delete Entry"
        loading={isReversingSettlement}
        onConfirm={async () => {
          if (!settlementToReverse || isReversingSettlement) return;
          setIsReversingSettlement(true);
          try {
            await reverseWeeklyLabourSettlement({
              settlement: settlementToReverse,
              reason: 'Admin deleted weekly salary entry',
            });
            setSettlementToReverse(null);
            toast.success(
              'Weekly Salary Deleted',
              'Recorded payment removed and remaining salary restored.',
            );
            await Promise.all([refetchBudget(), refetchLabor()]);
          } catch (err) {
            toast.error(
              'Delete Failed',
              parseAppError(err, 'Could not delete weekly salary entry.').message,
            );
          } finally {
            setIsReversingSettlement(false);
          }
        }}
        onCancel={() => {
          if (!isReversingSettlement) setSettlementToReverse(null);
        }}
      />

      <SiteDetailsDialogs
        site={site}
        selectedDate={selectedDate}
        onSelectDate={(d) => {
          setSelectedDate(d);
          labourState.setIsEditingAttendance(false);
        }}
        materialToDelete={null}
        isDeletingMaterial={false}
        onConfirmDeleteMaterial={() => {}}
        onCancelDeleteMaterial={() => {}}
        expenseToDelete={null}
        isDeletingExpense={false}
        onConfirmDeleteExpense={() => {}}
        onCancelDeleteExpense={() => {}}
        accountEntryToDelete={accountEntryToDelete}
        isDeletingAccountEntry={isDeletingAccountEntry}
        onConfirmDeleteAccountEntry={async () => {
          if (!accountEntryToDelete || isDeletingAccountEntry) return;
          const target = accountEntryToDelete;
          setIsDeletingAccountEntry(true);
          try {
            await siteAccounts.deleteEntry(target);
            setAccountEntryToDelete(null);
            await refetchBudget();
            if (target.source === 'site_labor_daily') {
              await refetchLabor();
            }
          } catch (err) {
            toast.error(
              'Delete Failed',
              parseAppError(err, 'Could not delete entry.').message,
            );
          } finally {
            setIsDeletingAccountEntry(false);
          }
        }}
        onCancelDeleteAccountEntry={() => {
          if (!isDeletingAccountEntry) setAccountEntryToDelete(null);
        }}
        roleToDelete={labourState.roleToDelete}
        isDeletingRole={labourState.isDeletingRole}
        onConfirmDeleteRole={labourState.handleConfirmDeleteRole}
        onCancelDeleteRole={() => labourState.setRoleToDelete(null)}
        laborToDelete={labourState.laborToDelete}
        isDeletingLabor={labourState.isDeletingLabor}
        onConfirmDeleteLabor={labourState.handleConfirmDeleteLabor}
        onCancelDeleteLabor={() => labourState.setLaborToDelete(null)}
        showConfirmDelete={siteActions.showConfirmDelete}
        isDeletingSite={siteActions.isDeleting}
        onConfirmDeleteSite={siteActions.handleDeleteConfirm}
        onCancelDeleteSite={() => siteActions.setShowConfirmDelete(false)}
        showDeleteSuccess={siteActions.showDeleteSuccess}
        deletedSiteName={siteActions.deletedSiteName}
        onCloseDeleteSuccess={siteActions.handleDeleteSuccessClose}
        attendanceError={labourState.attendanceError}
        onCloseAttendanceError={() => labourState.setAttendanceError(null)}
        deleteError={siteActions.deleteError}
        onCloseDeleteError={() => siteActions.setDeleteError(null)}
        showCompleteConfirm={siteActions.showCompleteConfirm}
        isUpdatingStatus={siteActions.isUpdatingStatus}
        onCloseCompleteConfirm={() => siteActions.setShowCompleteConfirm(false)}
        onConfirmCompleteSite={() => siteActions.handleToggleSiteStatus('Completed')}
        showDatePickerModal={showDatePickerModal}
        onCloseDatePicker={() => setShowDatePickerModal(false)}
        photoSheetVisible={siteActions.photoSheetVisible}
        onClosePhotoSheet={() => siteActions.setPhotoSheetVisible(false)}
        onTakePhoto={() => siteActions.handleUploadPhoto('camera')}
        onChooseGallery={() => siteActions.handleUploadPhoto('gallery')}
        onRemovePhoto={siteActions.handleRemovePhoto}
        showRemovePhotoConfirm={siteActions.showRemovePhotoConfirm}
        isRemovingPhoto={siteActions.uploadingCover}
        onConfirmRemovePhoto={siteActions.handleConfirmRemovePhoto}
        onCancelRemovePhoto={() => siteActions.setShowRemovePhotoConfirm(false)}
        photoPreviewVisible={siteActions.photoPreviewVisible}
        onClosePhotoPreview={() => siteActions.setPhotoPreviewVisible(false)}
      />
    </ScreenWrapper>
  );
}
