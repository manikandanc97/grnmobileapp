import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, BackHandler } from 'react-native';
import { useLocalSearchParams, router, usePathname } from 'expo-router';
import { CheckCircle2, RotateCcw, ArrowLeft, Plus, ArrowRight, ShoppingCart } from 'lucide-react-native';

import { useSiteDetails } from '@/hooks/useSites';
import { useMaterials } from '@/hooks/useMaterials';
import { useSiteLabor } from '@/hooks/useSiteLabor';
import { useExpenses } from '@/hooks/useExpenses';
import { useSiteBudget } from '@/hooks/useSiteBudget';
import { useCashBook } from '@/hooks/useCashBook';
import { useSiteLabourState } from '@/hooks/useSiteLabourState';
import { useSiteOperationsModals } from '@/hooks/useSiteOperationsModals';
import { useSiteActions } from '@/hooks/useSiteActions';

import { getMaterialMovements, computeSiteStockSummary, getSiteStockSummaryServer, MaterialStockSummary } from '@/services/materials';
import { MaterialMovementRow } from '@/types/database';
import { getTodayLocalDateStr } from '@/lib/dateUtils';
import { dataSync } from '@/lib/dataSync';
import { navigateBack } from '@/lib/navigationHistory';
import { parseAppError } from '@/lib/errorHandler';
import {
  stepSiteDate,
  filterSiteMaterials,
  computeSiteExpenseTotals,
  getSelectedDateExpenses,
  getSelectedDateMaterials,
  computeDailySpendMetrics,
} from '@/lib/siteDetailsCalculations';

import { SiteRatesModal } from '@/components/sites/details/SiteRatesModal';
import { SiteMaterialModal } from '@/components/sites/details/SiteMaterialModal';
import { SiteLabourModal } from '@/components/sites/details/SiteLabourModal';
import { SiteExpenseModal } from '@/components/sites/details/SiteExpenseModal';
import { SiteOverviewTab } from '@/components/sites/details/SiteOverviewTab';
import { SiteMaterialsTab } from '@/components/sites/details/SiteMaterialsTab';
import { SiteLabourTab } from '@/components/sites/details/SiteLabourTab';
import { SiteRatesTab } from '@/components/sites/details/SiteRatesTab';
import { SiteCostCashTab } from '@/components/sites/details/SiteCostCashTab';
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
import { Button } from '@/components/ui/Button';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { Colors, Spacing, Typography, Radius } from '@/constants/theme';

type SiteTab = 'overview' | 'materials' | 'labor' | 'rates' | 'cost';

const SITE_TABS: { key: SiteTab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'labor', label: 'Labour' },
  { key: 'materials', label: 'Materials' },
  { key: 'cost', label: 'Expenses' },
];

export default function SiteDetailsScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const pathname = usePathname();

  const [activeTab, setActiveTab] = useState<SiteTab>('overview');
  const [materialSubTab, setMaterialSubTab] = useState<'stock' | 'history'>('stock');
  const [materialSearchQuery, setMaterialSearchQuery] = useState('');
  const [debouncedMaterialSearch, setDebouncedMaterialSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedMaterialSearch(materialSearchQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [materialSearchQuery]);
  const [materialMovements, setMaterialMovements] = useState<MaterialMovementRow[]>([]);
  const [serverStockSummary, setServerStockSummary] = useState<MaterialStockSummary[] | null>(null);
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);

  const { site, loading, error, isOffline, lastUpdated, refetch: refetchSite } = useSiteDetails(id);
  const {
    materials, loading: materialsLoading, loadingMore: loadingMoreMaterials,
    loadMoreError: loadMoreMaterialsError, hasMore: hasMoreMaterials,
    refetch: refetchMaterials, loadMore: loadMoreMaterials,
  } = useMaterials(id, { paginated: true, pageSize: 10, searchQuery: debouncedMaterialSearch });
  const { expenses: siteExpenses, summaryStats: expenseSummaryStats, loading: expensesLoading, loadingMore: loadingMoreExpenses, loadMoreError: loadMoreExpensesError, hasMore: hasMoreExpenses, refetch: refetchExpenses, loadMore: loadMoreExpenses } = useExpenses(id, { paginated: true, pageSize: 10 });
  const { budgetSummary, loading: budgetLoading, refetch: refetchBudget } = useSiteBudget(id, { site, siteLoading: loading, refetchSite, materials, materialsLoading, refetchMaterials, expenses: siteExpenses, expensesLoading, refetchExpenses, expenseTotalOverride: expenseSummaryStats?.totalAmount ?? null, materialsPaginated: true });
  const { transactions: cashTransactions, summary: cashSummary, loading: cashLoading, loadingMore: loadingMoreCash, loadMoreError: loadMoreCashError, hasMore: hasMoreCash, loadMore: loadMoreCash } = useCashBook(id, undefined, { paginated: true, pageSize: 10 });
  const {
    labor, loading: laborLoading, refetch: refetchLabor, addLabor, editLabor, getRecentRates, selectedDate, setSelectedDate,
  } = useSiteLabor(id);

  useEffect(() => {
    if (!id) return;
    let active = true;
    const loadMovementsAndStock = (force = false) => {
      getMaterialMovements(id, undefined, force).then((rows) => { if (active) setMaterialMovements(rows); }).catch(() => {});
      getSiteStockSummaryServer(id).then((rows) => { if (active) setServerStockSummary(rows); }).catch(() => {});
    };
    loadMovementsAndStock(false);
    const unsub = dataSync.subscribe('materials', () => loadMovementsAndStock(true));
    return () => { active = false; unsub(); };
  }, [id]);

  const siteStockList = useMemo(
    () => serverStockSummary ?? computeSiteStockSummary(materials, materialMovements),
    [serverStockSummary, materials, materialMovements]
  );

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

  const siteActions = useSiteActions({ site, from, refetchSite });

  const filteredMaterials = useMemo(
    () => filterSiteMaterials(materials, materialSearchQuery),
    [materials, materialSearchQuery]
  );

  const { totalSiteExpenses, pendingSiteExpenses } = useMemo(() => {
    if (expenseSummaryStats) {
      return {
        totalSiteExpenses: expenseSummaryStats.totalAmount,
        pendingSiteExpenses: expenseSummaryStats.pendingAmount,
      };
    }
    return computeSiteExpenseTotals(siteExpenses);
  }, [expenseSummaryStats, siteExpenses]);

  const selectedDateExpenses = useMemo(() => getSelectedDateExpenses(siteExpenses, selectedDate), [siteExpenses, selectedDate]);
  const selectedDateMaterials = useMemo(() => getSelectedDateMaterials(materials, selectedDate), [materials, selectedDate]);

  const dailyMetrics = useMemo(
    () => computeDailySpendMetrics({
      labor, selectedDateMaterials, selectedDateExpenses,
      editingMaterialId: opsModals.editingMaterialId, matQuantity: opsModals.matQuantity,
      matUnitPrice: opsModals.matUnitPrice, editingExpenseId: opsModals.editingExpenseId, expAmount: opsModals.expAmount,
    }),
    [labor, selectedDateMaterials, selectedDateExpenses, opsModals.editingMaterialId, opsModals.matQuantity, opsModals.matUnitPrice, opsModals.editingExpenseId, opsModals.expAmount]
  );

  const changeDate = (days: number) => {
    const nextDate = stepSiteDate(selectedDate, days, getTodayLocalDateStr());
    if (nextDate !== selectedDate) {
      setSelectedDate(nextDate);
      labourState.setIsEditingAttendance(false);
    }
  };

  const handleBack = useCallback(() => {
    if (from === 'home') {
      router.replace('/(app)');
    } else {
      navigateBack(router, pathname);
    }
  }, [from, pathname]);

  useEffect(() => {
    const onBackPress = () => {
      if (from === 'home') {
        router.replace('/(app)');
        return true;
      }
      if (router.canGoBack()) return false;
      navigateBack(router, pathname);
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [from, pathname]);

  if (siteActions.isDeleted && siteActions.showDeleteSuccess) {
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
          <SiteDetailsSkeleton activeTab={activeTab} materialSubTab={materialSubTab} />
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
            onEdit={() => router.push({ pathname: '/(app)/sites/edit', params: { id: site.id } })}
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
            siteId={site.id}
            siteName={site.name}
            materialsLoading={materialsLoading}
            materialSubTab={materialSubTab}
            onChangeSubTab={setMaterialSubTab}
            siteStockList={siteStockList}
            filteredMaterials={filteredMaterials}
            materialSearchQuery={materialSearchQuery}
            onChangeSearchQuery={setMaterialSearchQuery}
            onOpenAddMaterial={opsModals.handleOpenAddMaterialModal}
            onOpenEditMaterial={opsModals.handleOpenEditMaterialModal}
            onRequestDeleteMaterial={opsModals.setMaterialToDelete}
            hasMoreMaterials={hasMoreMaterials}
            loadingMoreMaterials={loadingMoreMaterials}
            loadMoreMaterialsError={loadMoreMaterialsError}
            onLoadMoreMaterials={() => void loadMoreMaterials()}
          />
        )}

        {activeTab === 'labor' && (
          <SiteLabourTab
            siteId={site.id}
            selectedDate={selectedDate}
            labor={labor}
            laborLoading={laborLoading}
            cachedRecentRates={labourState.cachedRecentRates}
            todayWorkersCount={dailyMetrics.todayWorkersCount}
            todayLaborCost={dailyMetrics.todayLaborCost}
            onChangeDate={changeDate}
            onOpenDatePicker={() => setShowDatePickerModal(true)}
            onOpenLabourModal={() => labourState.handleOpenLabourModal()}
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

        {activeTab === 'cost' && (
          <SiteCostCashTab
            siteId={site.id}
            siteName={site.name}
            budgetSummary={budgetSummary}
            cashSummary={cashSummary}
            cashTransactions={cashTransactions}
            siteExpenses={siteExpenses}
            totalSiteExpenses={totalSiteExpenses}
            pendingSiteExpenses={pendingSiteExpenses}
            hasMoreCash={hasMoreCash} loadingMoreCash={loadingMoreCash} loadMoreCashError={loadMoreCashError} onLoadMoreCash={() => void loadMoreCash()}
            hasMoreExpenses={hasMoreExpenses} loadingMoreExpenses={loadingMoreExpenses} loadMoreExpensesError={loadMoreExpensesError} onLoadMoreExpenses={() => void loadMoreExpenses()}
            loading={(budgetLoading && !budgetSummary) || (cashLoading && cashTransactions.length === 0 && !cashSummary) || (expensesLoading && siteExpenses.length === 0)}
            onOpenAddExpense={opsModals.handleOpenAddExpenseModal} onOpenEditExpense={opsModals.handleOpenEditExpenseModal}
          />
        )}
      </ScrollView>

      {activeTab === 'labor' && (
        <View style={styles.bottomActionBar}>
          <Button
            title="Weekly Report"
            variant="outline"
            onPress={() =>
              router.push({
                pathname: '/(app)/labor/weekly',
                params: { siteId: site.id },
              } as never)
            }
            icon={<ArrowRight size={15} color={Colors.light.brand} />}
            style={{ flex: 1 }}
          />
          <Button
            title={dailyMetrics.todayWorkersCount > 0 ? 'Edit' : 'Add'}
            onPress={() => labourState.handleOpenLabourModal()}
            icon={<Plus size={16} color={Colors.light.onPrimary} />}
            style={{ flex: 1 }}
          />
        </View>
      )}

      {activeTab === 'materials' && (
        <View style={styles.bottomActionBar}>
          <Button
            title="Add Purchase"
            onPress={() => opsModals.handleOpenAddMaterialModal()}
            icon={<ShoppingCart size={16} color={Colors.light.onPrimary} />}
            style={{ flex: 1 }}
          />
        </View>
      )}

      <SiteRatesModal
        visible={labourState.showRatesModal}
        siteName={site.name}
        workerRates={labourState.workerRates}
        isSaving={labourState.isSavingRates}
        onChangeRate={(roleKey, val) =>
          labourState.setWorkerRates((prev) => ({ ...prev, [roleKey]: val }))
        }
        onClose={() => labourState.setShowRatesModal(false)}
        onSave={labourState.handleSaveRates}
      />

      <SiteMaterialModal
        visible={opsModals.showMaterialModal}
        isEditing={Boolean(opsModals.editingMaterialId)}
        selectedDate={selectedDate}
        siteName={site.name}
        matName={opsModals.matName}
        matCategory={opsModals.matCategory}
        matQuantity={opsModals.matQuantity}
        matUnit={opsModals.matUnit}
        matUnitPrice={opsModals.matUnitPrice}
        materialEntryTotal={dailyMetrics.materialEntryTotal}
        projectedMaterialDailyTotal={dailyMetrics.projectedMaterialDailyTotal}
        isSaving={opsModals.isSavingMaterial}
        isSaveDisabled={opsModals.isSaveMaterialDisabled}
        onChangeName={opsModals.setMatName}
        onChangeCategory={opsModals.setMatCategory}
        onChangeQuantity={opsModals.setMatQuantity}
        onChangeUnit={opsModals.setMatUnit}
        onChangeUnitPrice={opsModals.setMatUnitPrice}
        onClose={() => {
          opsModals.setShowMaterialModal(false);
          opsModals.resetMaterialForm();
        }}
        onSave={opsModals.handleSaveMaterialModal}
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

      <SiteExpenseModal
        visible={opsModals.showExpenseModal}
        isEditing={Boolean(opsModals.editingExpenseId)}
        selectedDate={selectedDate}
        siteName={site.name}
        expTitle={opsModals.expTitle}
        expAmount={opsModals.expAmount}
        expCategory={opsModals.expCategory}
        expPaymentStatus={opsModals.expPaymentStatus}
        expenseEntryTotal={dailyMetrics.expenseEntryTotal}
        projectedExpenseDailyTotal={dailyMetrics.projectedExpenseDailyTotal}
        isSaving={opsModals.isSavingExpense}
        isSaveDisabled={opsModals.isSaveExpenseDisabled}
        onChangeTitle={opsModals.setExpTitle}
        onChangeAmount={opsModals.setExpAmount}
        onChangeCategory={opsModals.setExpCategory}
        onChangePaymentStatus={opsModals.setExpPaymentStatus}
        onClose={() => {
          opsModals.setShowExpenseModal(false);
          opsModals.resetExpenseForm();
        }}
        onSave={opsModals.handleSaveExpenseModal}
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
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  backToOverviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: `${Colors.light.brand}10`,
    borderRadius: Radius.md,
    alignSelf: 'flex-start',
    marginBottom: Spacing.md,
  },
  backToOverviewText: {
    ...Typography.buttonCompact,
    color: Colors.light.brand,
  },
  bottomActionBar: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    backgroundColor: Colors.light.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
});
