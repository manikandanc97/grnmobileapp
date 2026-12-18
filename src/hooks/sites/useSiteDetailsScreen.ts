import { useState, useMemo, useCallback } from 'react';
import { router, useNavigation, usePathname } from 'expo-router';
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
import { navigateBack, type StackNavigationLike } from '@/lib/navigationHistory';
import { stepSiteDate, computeDailySpendMetrics } from '@/lib/siteDetailsCalculations';
import type { AccountsSubTab } from '@/components/sites/details/SiteAccountsTab';

export const SITE_TAB_KEYS: readonly SiteTab[] = ['overview', 'accounts', 'labor'];

export function useSiteDetailsScreen(id: string | undefined, from?: string) {
  const pathname = usePathname();
  const navigation = useNavigation();

  const [activeTab, setActiveTab] = useState<SiteTab>('overview');
  const [accountsSubTab, setAccountsSubTab] = useState<AccountsSubTab>('all');
  const [weeklyExportSheetVisible, setWeeklyExportSheetVisible] = useState(false);
  const [canExportWeekly, setCanExportWeekly] = useState(false);
  const [hasVisitedAccountsTab, setHasVisitedAccountsTab] = useState(false);
  const [hasVisitedLaborTab, setHasVisitedLaborTab] = useState(false);
  const [hasRequestedLaborEdit, setHasRequestedLaborEdit] = useState(false);
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);

  const accountsSummaryOnly = !(hasVisitedAccountsTab || activeTab === 'accounts');
  const laborEnabled = hasVisitedLaborTab || activeTab === 'labor' || hasRequestedLaborEdit;

  const { site, loading, error, isOffline, lastUpdated, refetch: refetchSite } = useSiteDetails(id);
  const siteAccounts = useSiteAccounts(id, undefined, { summaryOnly: accountsSummaryOnly });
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
    enabled: laborEnabled,
  });

  const budgetSummary = useMemo(() => {
    if (!site || !siteAccounts.summary) return null;
    const parsedBudget = site.budget ? parseBudgetInput(site.budget) : 0;
    const { materials, labour, expenses } = siteAccounts.summary.cashOutflows;
    return calculateBudgetSummary(parsedBudget || 0, materials, labour, expenses);
  }, [site, siteAccounts.summary]);

  const budgetLoading = loading || (siteAccounts.loading && !siteAccounts.summary);

  const refetchSiteAccounts = siteAccounts.refetch;
  const refetchBudget = useCallback(async () => {
    await Promise.all([refetchSite(), refetchSiteAccounts()]);
  }, [refetchSite, refetchSiteAccounts]);

  const labourState = useSiteLabourState({
    siteId: id,
    siteName: site?.name,
    enabled: laborEnabled,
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

  const handleRequestLaborEdit = useCallback(() => setHasRequestedLaborEdit(true), []);

  const accountEntryActions = useSiteAccountEntryActions({
    site,
    settlements: siteAccounts.settlements,
    allocatedAdvanceIds: siteAccounts.allocatedAdvanceIds,
    selectedDate,
    setSelectedDate,
    labor,
    laborLoading,
    laborEnabled,
    onRequestLaborEdit: handleRequestLaborEdit,
    setIsEditingAttendance: labourState.setIsEditingAttendance,
    onOpenLabourModal: labourState.handleOpenLabourModal,
  });

  const handleVisitAccountsTab = useCallback(() => setHasVisitedAccountsTab(true), []);
  const handleVisitLaborTab = useCallback(() => setHasVisitedLaborTab(true), []);
  const handleResetOnSiteChange = useCallback(() => {
    setAccountsSubTab('all');
    setWeeklyExportSheetVisible(false);
    setHasVisitedAccountsTab(false);
    setHasVisitedLaborTab(false);
    setHasRequestedLaborEdit(false);
  }, []);

  const pager = useSiteDetailsPager({
    siteId: id,
    tabKeys: SITE_TAB_KEYS,
    activeTab,
    setActiveTab,
    onVisitAccountsTab: handleVisitAccountsTab,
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

  const setIsEditingAttendance = labourState.setIsEditingAttendance;
  const changeDate = useCallback(
    (days: number) => {
      const nextDate = stepSiteDate(selectedDate, days, getTodayLocalDateStr());
      if (nextDate !== selectedDate) {
        setSelectedDate(nextDate);
        setIsEditingAttendance(false);
      }
    },
    [selectedDate, setSelectedDate, setIsEditingAttendance],
  );

  const selectDateAndResetEdit = useCallback(
    (d: string) => {
      setSelectedDate(d);
      setIsEditingAttendance(false);
    },
    [setSelectedDate, setIsEditingAttendance],
  );

  const handleBack = useCallback(() => {
    navigateBack(
      router,
      pathname,
      from === 'home' ? '/(app)' : '/(app)/sites',
      navigation as unknown as StackNavigationLike,
    );
  }, [from, pathname, navigation]);

  return {
    site,
    loading,
    error,
    isOffline,
    lastUpdated,
    refetchSite,
    activeTab,
    accountsSubTab,
    setAccountsSubTab,
    weeklyExportSheetVisible,
    setWeeklyExportSheetVisible,
    canExportWeekly,
    setCanExportWeekly,
    showDatePickerModal,
    setShowDatePickerModal,
    siteAccounts,
    labor,
    laborHistory,
    laborHistoryLoading,
    laborLoading,
    refetchLabor,
    selectedDate,
    budgetSummary,
    budgetLoading,
    refetchBudget,
    labourState,
    siteActions,
    accountEntryActions,
    pager,
    dailyMetrics,
    changeDate,
    selectDateAndResetEdit,
    handleBack,
  };
}
