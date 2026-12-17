import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useLocalSearchParams, router, usePathname, useNavigation } from 'expo-router';
import {
  CheckCircle2,
  RotateCcw,
  ArrowLeft,
  Plus,
  ArrowRight,
  ShoppingCart,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react-native';

import { useSiteDetails } from '@/hooks/useSites';
import { useMaterials } from '@/hooks/useMaterials';
import { useMaterialMovements } from '@/hooks/useMaterialMovements';
import { useSiteLabor } from '@/hooks/useSiteLabor';
import { useExpenses } from '@/hooks/useExpenses';
import { useSiteBudget } from '@/hooks/useSiteBudget';
import { useSiteAccounts } from '@/hooks/useSiteAccounts';
import { useSiteLabourState } from '@/hooks/useSiteLabourState';
import { useSiteOperationsModals } from '@/hooks/useSiteOperationsModals';
import { useSiteActions } from '@/hooks/useSiteActions';

import { computeSiteStockSummary, getSiteStockSummaryServer, MaterialStockSummary } from '@/services/materials';
import { useMasterData, mergeUniqueCategories, normalizeCategoryName } from '@/hooks/useMasterData';
import { getTodayLocalDateStr } from '@/lib/dateUtils';
import { dataSync } from '@/lib/dataSync';
import { navigateBack, safePush, type StackNavigationLike } from '@/lib/navigationHistory';
import { parseAppError } from '@/lib/errorHandler';
import { stepSiteDate, filterSiteMaterials, computeDailySpendMetrics } from '@/lib/siteDetailsCalculations';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { isSitePaymentEntryKind } from '@/lib/sitePaymentForm';

import { SiteRatesModal } from '@/components/sites/details/SiteRatesModal';
import { SiteLabourModal } from '@/components/sites/details/SiteLabourModal';
import { SiteOverviewTab } from '@/components/sites/details/SiteOverviewTab';
import { SiteMaterialsTab, MaterialTab } from '@/components/sites/details/SiteMaterialsTab';
import { SiteLabourTab } from '@/components/sites/details/SiteLabourTab';
import { SiteRatesTab } from '@/components/sites/details/SiteRatesTab';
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
import { Colors, LayoutTokens, Spacing, Typography, Radius } from '@/constants/theme';

type SiteTab = 'overview' | 'materials' | 'labor' | 'rates' | 'accounts';

const SITE_TABS: { key: SiteTab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'labor', label: 'Labour' },
  { key: 'materials', label: 'Materials' },
  { key: 'accounts', label: 'Accounts' },
];

export default function SiteDetailsScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const pathname = usePathname();
  const navigation = useNavigation();

  const [activeTab, setActiveTab] = useState<SiteTab>('overview');
  const [materialSubTab, setMaterialSubTab] = useState<MaterialTab>('stock');
  const [materialSearchQuery, setMaterialSearchQuery] = useState('');
  const [debouncedMaterialSearch, setDebouncedMaterialSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedMaterialSearch(materialSearchQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [materialSearchQuery]);
  const { categories: masterCategories } = useMasterData();
  const [materialCategory, setMaterialCategory] = useState<string>('All');
  const [serverStockSummary, setServerStockSummary] = useState<MaterialStockSummary[] | null>(null);
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);
  const [accountEntryToDelete, setAccountEntryToDelete] = useState<UnifiedLedgerItem | null>(null);
  const [isDeletingAccountEntry, setIsDeletingAccountEntry] = useState(false);

  const { site, loading, error, isOffline, lastUpdated, refetch: refetchSite } = useSiteDetails(id);
  const {
    materials, loading: materialsLoading, loadingMore: loadingMoreMaterials,
    loadMoreError: loadMoreMaterialsError, hasMore: hasMoreMaterials,
    refetch: refetchMaterials, loadMore: loadMoreMaterials,
  } = useMaterials(id, {
    paginated: true,
    pageSize: 10,
    category: materialSubTab === 'history' ? materialCategory : undefined,
    searchQuery: debouncedMaterialSearch,
  });
  const { expenses: siteExpenses, summaryStats: expenseSummaryStats, loading: expensesLoading, refetch: refetchExpenses } = useExpenses(id, { paginated: true, pageSize: 10 });
  const { budgetSummary, loading: budgetLoading, refetch: refetchBudget } = useSiteBudget(id, { site, siteLoading: loading, refetchSite, materials, materialsLoading, refetchMaterials, expenses: siteExpenses, expensesLoading, refetchExpenses, expenseTotalOverride: expenseSummaryStats?.totalAmount ?? null, materialsPaginated: true });
  const siteAccounts = useSiteAccounts(id);
  const {
    labor, loading: laborLoading, refetch: refetchLabor, addLabor, editLabor, getRecentRates, selectedDate, setSelectedDate,
  } = useSiteLabor(id);

  const {
    movements: materialMovements,
    pagedMovements,
    movementsLoading,
    loadingMoreMovements,
    loadMoreMovementsError,
    hasMoreMovements,
    loadMovements,
    loadPagedMovements,
    loadMoreMovements,
  } = useMaterialMovements({
    siteId: id,
    searchQuery: debouncedMaterialSearch,
    loadPaged: activeTab === 'materials' && materialSubTab === 'movements',
  });

  const loadStockSummary = useCallback(() => {
    if (!id) return;
    getSiteStockSummaryServer(id).then((rows) => { setServerStockSummary(rows); }).catch(() => {});
  }, [id]);

  useEffect(() => {
    if (!id) return;
    loadStockSummary();
    const unsub = dataSync.subscribe('materials', loadStockSummary);
    return () => { unsub(); };
  }, [id, loadStockSummary]);

  const materialCategories = useMemo(
    () => ['All', ...mergeUniqueCategories(masterCategories, materials.map((m) => m.category))],
    [masterCategories, materials],
  );

  const siteStockList = useMemo(() => {
    const base = serverStockSummary ?? computeSiteStockSummary(materials, materialMovements);
    const q = materialSearchQuery.trim().toLowerCase();
    const activeCatKey = normalizeCategoryName(materialCategory).toLowerCase();
    return base.filter((item) => {
      const matchesCat =
        materialCategory === 'All' ||
        normalizeCategoryName(item.category).toLowerCase() === activeCatKey;
      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [serverStockSummary, materials, materialMovements, materialSearchQuery, materialCategory]);

  const labourState = useSiteLabourState({
    siteId: id,
    siteName: site?.name,
    labor,
    selectedDate,
    getRecentRates,
    addLabor,
    editLabor,
    refetchLabor,
    refetchBudget,
  });

  const opsModals = useSiteOperationsModals({
    siteId: site?.id ?? id,
    selectedDate,
    refetchMaterials,
    refetchExpenses,
    refetchBudget,
  });

  const siteActions = useSiteActions({
    site,
    from,
    pathname,
    refetchSite,
    navigation: navigation as unknown as StackNavigationLike,
  });

  const filteredMaterials = useMemo(() => {
    const base = filterSiteMaterials(materials, materialSearchQuery);
    if (materialCategory === 'All') return base;
    const activeCatKey = normalizeCategoryName(materialCategory).toLowerCase();
    return base.filter((m) => normalizeCategoryName(m.category).toLowerCase() === activeCatKey);
  }, [materials, materialSearchQuery, materialCategory]);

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

  const activeMainTab = activeTab === 'rates' ? 'labor' : activeTab;

  const renderTabBar = () => (
    <AppTabs
      tabs={SITE_TABS}
      activeKey={activeMainTab}
      onSelect={setActiveTab}
      variant="equal"
    />
  );

  if (loading && !site) {
    return (
      <ScreenWrapper>
        <ScreenHeader title="Site Details" subtitle="Loading project..." showBack onBack={handleBack} />
        {renderTabBar()}
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          <SiteDetailsSkeleton activeTab={activeTab} materialSubTab={materialSubTab === 'stock' ? 'stock' : 'history'} />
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
        <View style={styles.errorContainer}>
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
            onEdit={() => safePush(router, { pathname: '/(app)/sites/edit', params: { id: site.id } })}
            onDelete={() => siteActions.setShowConfirmDelete(true)}
            editLabel="Edit Site"
            deleteLabel="Delete Site"
            customActions={[
              site.status === 'Completed'
                ? {
                    key: 'reopen',
                    label: 'Reopen Site (Active)',
                    icon: <RotateCcw size={16} color={Colors.light.brand} />,
                    onPress: () => siteActions.handleToggleSiteStatus('In Progress'),
                  }
                : {
                    key: 'complete',
                    label: 'Mark as Completed',
                    icon: <CheckCircle2 size={16} color={Colors.light.success} />,
                    onPress: () => siteActions.setShowCompleteConfirm(true),
                  },
            ]}
          />
        }
      />

      <OfflineIndicator
        lastUpdated={lastUpdated}
        onRetry={refetchSite}
        style={{ marginHorizontal: Spacing.md, marginTop: Spacing.sm }}
      />

      {renderTabBar()}

      {activeTab === 'accounts' ? (
        <SiteAccountsTab
          siteName={site.name}
          isSiteReadOnly={site.status === 'Completed'}
          summary={siteAccounts.summary}
          filteredSummary={siteAccounts.filteredSummary}
          hasActiveFilters={siteAccounts.hasActiveFilters}
          searchQuery={siteAccounts.searchQuery}
          filters={siteAccounts.filters}
          entries={siteAccounts.entries}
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
            safePush(router, {
              pathname: '/(app)/sites/quick-expense',
              params: { siteId: site.id, siteName: site.name },
            })
          }
          onEditEntry={(entry) => {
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
            safePush(router, {
              pathname: '/(app)/sites/quick-expense',
              params: { id: entry.sourceId, siteId: site.id, siteName: site.name },
            });
          }}
          onRequestDeleteEntry={setAccountEntryToDelete}
        />
      ) : (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {activeTab === 'rates' && (
          <Pressable style={styles.backToOverviewBtn} onPress={() => setActiveTab('overview')}>
            <ArrowLeft size={14} color={Colors.light.brand} />
            <Text style={styles.backToOverviewText}>Back to Overview</Text>
          </Pressable>
        )}

        {activeTab === 'overview' && (
          <SiteOverviewTab
            site={site}
            budgetSummary={budgetSummary}
            budgetLoading={budgetLoading}
            uploadingCover={siteActions.uploadingCover}
            isUpdatingStatus={siteActions.isUpdatingStatus}
            onReopenSite={() => siteActions.handleToggleSiteStatus('In Progress')}
            onOpenPhotoPreview={() => siteActions.setPhotoPreviewVisible(true)}
            onOpenPhotoSheet={() => siteActions.setPhotoSheetVisible(true)}
            onSelectTab={setActiveTab}
          />
        )}

        {activeTab === 'materials' && (
          <SiteMaterialsTab
            siteName={site.name}
            isSiteReadOnly={site.status === 'Completed'}
            materialsLoading={materialsLoading}
            movementsLoading={movementsLoading}
            materialSubTab={materialSubTab}
            onChangeSubTab={setMaterialSubTab}
            siteStockList={siteStockList}
            filteredMaterials={filteredMaterials}
            movements={pagedMovements}
            materialSearchQuery={materialSearchQuery}
            onChangeSearchQuery={setMaterialSearchQuery}
            categories={materialCategories}
            activeCategory={materialCategory}
            onChangeCategory={setMaterialCategory}
            onOpenEditMaterial={(mat) => safePush(router, { pathname: '/(app)/materials/edit', params: { id: mat.id, lockSite: '1' } })}
            onRequestDeleteMaterial={opsModals.setMaterialToDelete}
            onMovementSaved={async () => {
              loadStockSummary();
              await loadMovements(true);
              if (materialSubTab === 'movements') await loadPagedMovements();
            }}
            hasMoreMaterials={hasMoreMaterials}
            loadingMoreMaterials={loadingMoreMaterials}
            loadMoreMaterialsError={loadMoreMaterialsError}
            onLoadMoreMaterials={() => void loadMoreMaterials()}
            hasMoreMovements={hasMoreMovements}
            loadingMoreMovements={loadingMoreMovements}
            loadMoreMovementsError={loadMoreMovementsError}
            onLoadMoreMovements={() => void loadMoreMovements()}
          />
        )}

        {activeTab === 'labor' && (
          <SiteLabourTab
            selectedDate={selectedDate}
            labor={labor}
            laborLoading={laborLoading}
            cachedRecentRates={labourState.cachedRecentRates}
            todayWorkersCount={dailyMetrics.todayWorkersCount}
            todayLaborCost={dailyMetrics.todayLaborCost}
            onChangeDate={changeDate}
            onOpenDatePicker={() => setShowDatePickerModal(true)}
          />
        )}

        {activeTab === 'rates' && (
          <SiteRatesTab
            siteName={site.name}
            labor={labor}
            cachedRecentRates={labourState.cachedRecentRates}
            materials={materials}
            loading={laborLoading && materialsLoading && materials.length === 0 && !labor}
            onOpenRatesModal={labourState.handleOpenRatesModal}
          />
        )}
      </ScrollView>
      )}

      {activeTab === 'labor' && (
        <BottomActionBar aboveTabBar>
          <Button
            title="Weekly Report"
            variant="outline"
            onPress={() =>
              safePush(router, {
                pathname: '/(app)/labor/weekly',
                params: { siteId: site.id },
              })
            }
            icon={<ArrowRight size={15} color={Colors.light.brand} />}
            style={{ flex: 1 }}
          />
          {site.status !== 'Completed' && (
            <Button
              title={dailyMetrics.todayWorkersCount > 0 ? 'Edit' : 'Add'}
              onPress={() => labourState.handleOpenLabourModal()}
              icon={<Plus size={16} color={Colors.light.onPrimary} />}
              style={{ flex: 1 }}
            />
          )}
        </BottomActionBar>
      )}

      {activeTab === 'materials' && site.status !== 'Completed' && (
        <BottomActionBar aboveTabBar>
          <Button
            title="Add Purchase"
            onPress={() => safePush(router, { pathname: '/(app)/materials/add', params: { siteId: site.id } })}
            icon={<ShoppingCart size={16} color={Colors.light.onPrimary} />}
            style={{ flex: 1 }}
          />
        </BottomActionBar>
      )}

      {activeTab === 'accounts' && site.status !== 'Completed' && (
        <BottomActionBar aboveTabBar style={{ gap: Spacing.xs }}>
          <Button
            title="Payment In"
            size="compact"
            variant="outline"
            onPress={() =>
              safePush(router, {
                pathname: '/(app)/sites/site-payment',
                params: { siteId: site.id, siteName: site.name, kind: 'payment_in' },
              })
            }
            icon={<ArrowDownLeft size={14} color={Colors.light.success} strokeWidth={2.2} />}
            style={{
              flex: 1,
              borderColor: Colors.light.success,
              backgroundColor: Colors.light.successBg,
              paddingHorizontal: 6,
            }}
            textStyle={{ color: Colors.light.success, fontSize: 12 }}
          />
          <Button
            title="Payment Out"
            size="compact"
            variant="outline"
            onPress={() =>
              safePush(router, {
                pathname: '/(app)/sites/site-payment',
                params: { siteId: site.id, siteName: site.name, kind: 'payment_out' },
              })
            }
            icon={<ArrowUpRight size={14} color={Colors.light.error} strokeWidth={2.2} />}
            style={{
              flex: 1,
              borderColor: Colors.light.error,
              backgroundColor: Colors.light.errorBg,
              paddingHorizontal: 6,
            }}
            textStyle={{ color: Colors.light.error, fontSize: 12 }}
          />
          <Button
            title="Add Expense"
            size="compact"
            onPress={() =>
              safePush(router, {
                pathname: '/(app)/sites/quick-expense',
                params: { siteId: site.id, siteName: site.name },
              })
            }
            icon={<Plus size={14} color={Colors.light.onPrimary} />}
            style={{ flex: 1, paddingHorizontal: 6 }}
            textStyle={{ fontSize: 12 }}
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
        rateEditorRoleKey={labourState.rateEditorRoleKey}
        modalTotalWorkers={labourState.modalTotalWorkers}
        modalTotalWages={labourState.modalTotalWages}
        isSaving={labourState.isSavingAttendance}
        isSaveDisabled={!labourState.hasLabourChanges}
        onSelectTrade={labourState.setModalTrade}
        onSelectShift={labourState.setModalShift}
        onChangeWorkerCount={labourState.handleChangeWorkerCount}
        onToggleRateEditor={labourState.setRateEditorRoleKey}
        onChangeWorkerRate={(roleKey, val) =>
          labourState.setWorkerRates((prev) => ({ ...prev, [roleKey]: val }))
        }
        onClose={labourState.handleCloseLabourModal}
        onSave={labourState.handleSaveAttendance}
      />

      <SiteDetailsDialogs
        site={site}
        selectedDate={selectedDate}
        onSelectDate={(d) => {
          setSelectedDate(d);
          labourState.setIsEditingAttendance(false);
        }}
        materialToDelete={opsModals.materialToDelete}
        isDeletingMaterial={opsModals.isDeletingMaterial}
        onConfirmDeleteMaterial={opsModals.handleConfirmDeleteMaterial}
        onCancelDeleteMaterial={() => opsModals.setMaterialToDelete(null)}
        expenseToDelete={opsModals.expenseToDelete}
        isDeletingExpense={opsModals.isDeletingExpense}
        onConfirmDeleteExpense={opsModals.handleConfirmDeleteExpense}
        onCancelDeleteExpense={() => opsModals.setExpenseToDelete(null)}
        accountEntryToDelete={accountEntryToDelete}
        isDeletingAccountEntry={isDeletingAccountEntry}
        onConfirmDeleteAccountEntry={async () => {
          if (!accountEntryToDelete || isDeletingAccountEntry) return;
          setIsDeletingAccountEntry(true);
          try {
            await siteAccounts.deleteEntry(accountEntryToDelete);
            setAccountEntryToDelete(null);
            await Promise.all([refetchExpenses(), refetchBudget()]);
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

const styles = StyleSheet.create({
  errorContainer: {
    flex: 1,
    padding: Spacing.xl,
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  backToOverviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.smd,
    backgroundColor: Colors.light.brandBg,
    borderRadius: Radius.md,
    alignSelf: 'flex-start',
    marginBottom: Spacing.md,
  },
  backToOverviewText: {
    ...Typography.buttonCompact,
    color: Colors.light.brand,
  },
});
