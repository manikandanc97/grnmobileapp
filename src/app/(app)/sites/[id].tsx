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
import {
  CheckCircle2,
  RotateCcw,
  Plus,
  ArrowRight,
} from 'lucide-react-native';

import { useSiteDetails } from '@/hooks/useSites';
import { useSiteLabor } from '@/hooks/useSiteLabor';
import { useSiteAccounts } from '@/hooks/useSiteAccounts';
import { useSiteLabourState } from '@/hooks/useSiteLabourState';
import { useSiteActions } from '@/hooks/useSiteActions';

import { parseBudgetInput } from '@/services/sites';
import { calculateBudgetSummary } from '@/lib/finance';
import { getTodayLocalDateStr } from '@/lib/dateUtils';
import { navigateBack, safePush, type StackNavigationLike } from '@/lib/navigationHistory';
import { parseAppError } from '@/lib/errorHandler';
import { stepSiteDate, computeDailySpendMetrics } from '@/lib/siteDetailsCalculations';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { isSitePaymentEntryKind } from '@/lib/sitePaymentForm';

import { SiteRatesModal } from '@/components/sites/details/SiteRatesModal';
import { SiteLabourModal } from '@/components/sites/details/SiteLabourModal';
import { SiteQuickExpenseModal } from '@/components/sites/details/SiteQuickExpenseModal';
import { SiteOverviewTab } from '@/components/sites/details/SiteOverviewTab';
import { SiteLabourTab } from '@/components/sites/details/SiteLabourTab';
import { SiteAccountsTab } from '@/components/sites/details/SiteAccountsTab';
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

const SITE_TABS: { key: SiteTab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'accounts', label: 'Accounts' },
  { key: 'labor', label: 'Labour' },
];

export default function SiteDetailsScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const pathname = usePathname();
  const navigation = useNavigation();
  const { width: windowWidth } = useWindowDimensions();
  const theme = useTheme();

  const [activeTab, setActiveTab] = useState<SiteTab>('overview');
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
  const [accountEntryToDelete, setAccountEntryToDelete] = useState<UnifiedLedgerItem | null>(null);
  const [isDeletingAccountEntry, setIsDeletingAccountEntry] = useState(false);
  const pendingLabourEditRef = useRef<{ date: string; workKey?: string } | null>(null);

  const { site, loading, error, isOffline, lastUpdated, refetch: refetchSite } = useSiteDetails(id);
  const siteAccounts = useSiteAccounts(id);
  const {
    labor, history: laborHistory, historyLoading: laborHistoryLoading, loading: laborLoading, refetch: refetchLabor, addLabor, editLabor, deleteLabor, getRecentRates, selectedDate, setSelectedDate,
  } = useSiteLabor(id, undefined, { enabled: hasVisitedLaborTab || activeTab === 'labor' });

  const budgetSummary = useMemo(() => {
    if (!site || !siteAccounts.summary) return null;
    const parsedBudget = site.budget ? parseBudgetInput(site.budget) : 0;
    const { materials, labourWages, expenses } = siteAccounts.summary.projectCost;
    return calculateBudgetSummary(parsedBudget || 0, materials, labourWages, expenses);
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
    if (activeTab !== 'labor' || selectedDate !== pending.date || laborLoading) return;
    if (labor && labor.work_date !== pending.date) return;
    pendingLabourEditRef.current = null;
    labourState.handleOpenLabourModal(pending.workKey);
  }, [activeTab, selectedDate, laborLoading, labor, labourState]);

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
        <ScreenHeader title="Site Details" subtitle="Loading project..." showBack onBack={handleBack} />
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
                    icon: <RotateCcw size={16} color={theme.brand} />,
                    onPress: () => siteActions.handleToggleSiteStatus('In Progress'),
                  }
                : {
                    key: 'complete',
                    label: 'Mark as Completed',
                    icon: <CheckCircle2 size={16} color={theme.success} />,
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
              isSiteReadOnly={site.status === 'Completed'}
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
                if (entry.source === 'site_labor_daily') {
                  const targetDate = entry.date || selectedDate;
                  labourState.setIsEditingAttendance(false);
                  if (targetDate === selectedDate && !laborLoading) {
                    handleSelectTab('labor');
                    labourState.handleOpenLabourModal(entry.labourMeta?.workKey);
                  } else {
                    pendingLabourEditRef.current = {
                      date: targetDate,
                      workKey: entry.labourMeta?.workKey,
                    };
                    setSelectedDate(targetDate);
                    handleSelectTab('labor');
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
              onRequestDeleteEntry={setAccountEntryToDelete}
            />
          </View>

          <ScrollView
            style={{ width: pagerWidth }}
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
        </Animated.ScrollView>
      </View>

      {activeTab === 'labor' && (
        <BottomActionBar>
          <Button
            title="Weekly Salary"
            variant="outline"
            onPress={() =>
              safePush(router, {
                pathname: '/(app)/labor/weekly',
                params: { siteId: site.id },
              })
            }
            icon={<ArrowRight size={15} color={theme.brand} />}
            className="flex-1"
          />
          {site.status !== 'Completed' && (
            <Button
              title={dailyMetrics.todayWorkersCount > 0 ? 'Edit' : 'Add'}
              onPress={() => labourState.handleOpenLabourModal()}
              icon={<Plus size={16} color={theme.onPrimary} />}
              className="flex-1"
            />
          )}
        </BottomActionBar>
      )}

      {activeTab === 'accounts' && site.status !== 'Completed' && (
        <BottomActionBar>
          <Button
            title="Add Expense"
            onPress={() =>
              setExpenseModalState({ visible: true, mode: 'create' })
            }
            icon={<Plus size={16} color={theme.onPrimary} />}
            className="flex-1"
          />
        </BottomActionBar>
      )}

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
          setIsDeletingAccountEntry(true);
          try {
            await siteAccounts.deleteEntry(accountEntryToDelete);
            setAccountEntryToDelete(null);
            await refetchBudget();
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
