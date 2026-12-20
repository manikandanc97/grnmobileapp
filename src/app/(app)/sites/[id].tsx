import React from 'react';
import { View, ScrollView } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes, TabTokens } from '@/constants/theme';
import { safePush } from '@/lib/navigationHistory';
import { parseAppError } from '@/lib/errorHandler';
import { useSiteDetailsScreen } from '@/hooks/sites/useSiteDetailsScreen';
import { SiteDetailsPager } from '@/components/sites/details/SiteDetailsPager';
import { SiteDetailsModalsSection } from '@/components/sites/details/SiteDetailsModalsSection';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { EntityActionMenu } from '@/components/actions/EntityActionMenu';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { SiteDetailsSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { AppTabs } from '@/components/ui/AppTabs';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { useTheme } from '@/hooks/use-theme';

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
  const { id, from, tab, date } = useLocalSearchParams<{
    id: string;
    from?: string;
    tab?: string;
    date?: string;
  }>();
  const theme = useTheme();
  const initialTab = tab === 'accounts' || tab === 'labor' ? tab : 'overview';
  const s = useSiteDetailsScreen(id, from, { initialTab, initialDate: date });
  const setShowDatePickerModal = s.setShowDatePickerModal;
  const handleOpenDatePicker = React.useCallback(
    () => setShowDatePickerModal(true),
    [setShowDatePickerModal],
  );

  if (s.siteActions.isDeleted) {
    if (s.siteActions.showDeleteSuccess) {
      return (
        <ScreenWrapper>
          <SuccessDialog
            visible={s.siteActions.showDeleteSuccess}
            title="Site Deleted"
            message={`"${s.siteActions.deletedSiteName || 'Site'}" has been removed from active projects.`}
            buttonText="Done"
            onClose={s.siteActions.handleDeleteSuccessClose}
          />
        </ScreenWrapper>
      );
    }
    if (!s.site) {
      return <ScreenWrapper>{null}</ScreenWrapper>;
    }
  }

  const renderTabBar = () => (
    <AppTabs
      tabs={SITE_TABS}
      activeKey={s.activeTab}
      onSelect={s.pager.handleSelectTab}
      scrollProgress={s.pager.scrollProgress}
      variant="equal"
    />
  );

  if (s.loading && !s.site) {
    return (
      <ScreenWrapper>
        <ScreenHeader title="Site Details" showBack onBack={s.handleBack} />
        {renderTabBar()}
        <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="px-screen-x pt-md pb-xl">
          <SiteDetailsSkeleton activeTab={s.activeTab} />
        </ScrollView>
      </ScreenWrapper>
    );
  }

  if (!s.site || s.error) {
    if (!s.site && (s.isOffline || (s.error && parseAppError(s.error).isNetworkError))) {
      return (
        <ScreenWrapper>
          <ScreenHeader title="Offline" showBack onBack={s.handleBack} />
          <NoInternetScreen onRetry={s.refetchSite} />
        </ScreenWrapper>
      );
    }
    const parsed = s.error
      ? parseAppError(s.error)
      : { title: 'Site not found', message: 'The requested site could not be found.' };
    return (
      <ScreenWrapper>
        <ScreenHeader title={parsed.title} showBack onBack={s.handleBack} />
        <View className="flex-1 p-xl justify-center">
          <ErrorState title={parsed.title} message={parsed.message} onRetry={s.refetchSite} retryLabel="Retry" />
        </View>
      </ScreenWrapper>
    );
  }

  return (
    <ScreenWrapper>
      <ScreenHeader
        title={s.site.name}
        subtitle={
          s.site.status === 'Completed'
            ? `Completed • ${s.site.type} • ${s.site.location}`
            : `${s.site.type} • ${s.site.location}`
        }
        showBack
        onBack={s.handleBack}
        actionButton={
          <EntityActionMenu
            title={s.site.name}
            subtitle={`${s.site.type} • ${s.site.location}`}
            triggerIconColor={theme.brand}
            onEdit={() => safePush(router, { pathname: '/(app)/sites/edit', params: { id: s.site!.id } })}
            onDelete={() => s.siteActions.setShowConfirmDelete(true)}
            editLabel="Edit Site"
            deleteLabel="Delete Site"
            customActions={[
              s.site.status === 'Completed'
                ? {
                    key: 'reopen',
                    label: 'Reopen Site (Active)',
                    icon: <AppIcon name="reopen" size={IconSizes.sm} tone="brand" />,
                    onPress: () => s.siteActions.handleToggleSiteStatus('In Progress'),
                  }
                : {
                    key: 'complete',
                    label: 'Mark as Completed',
                    icon: <AppIcon name="success" size={IconSizes.sm} tone="success" />,
                    onPress: () => s.siteActions.setShowCompleteConfirm(true),
                  },
            ]}
          />
        }
      />

      <View className="px-screen-x pt-sm">
        <OfflineIndicator lastUpdated={s.lastUpdated} onRetry={s.refetchSite} />
      </View>

      {renderTabBar()}

      <View className="flex-1" onLayout={s.pager.handlePagerLayout}>
        <SiteDetailsPager
          site={s.site}
          pagerWidth={s.pager.pagerWidth}
          pagerRef={s.pager.pagerRef}
          visitedTabs={s.pager.visitedTabs}
          scrollHandler={s.pager.scrollHandler}
          syncTabFromOffset={s.pager.syncTabFromOffset}
          handleSelectTab={s.pager.handleSelectTab}
          budgetSummary={s.budgetSummary}
          budgetLoading={s.budgetLoading}
          siteActions={s.siteActions}
          siteAccounts={s.siteAccounts}
          accountsSubTab={s.accountsSubTab}
          setAccountsSubTab={s.setAccountsSubTab}
          weeklyExportSheetVisible={s.weeklyExportSheetVisible}
          setWeeklyExportSheetVisible={s.setWeeklyExportSheetVisible}
          canExportWeekly={s.canExportWeekly}
          setCanExportWeekly={s.setCanExportWeekly}
          accountEntryActions={s.accountEntryActions}
          labor={s.labor}
          laborLoading={s.laborLoading}
          laborHistory={s.laborHistory}
          laborHistoryLoading={s.laborHistoryLoading}
          labourState={s.labourState}
          selectedDate={s.selectedDate}
          dailyMetrics={s.dailyMetrics}
          onChangeDate={s.changeDate}
          onSelectDate={s.selectDateAndResetEdit}
          onOpenDatePicker={handleOpenDatePicker}
        />
      </View>

      <SiteDetailsModalsSection
        site={s.site}
        selectedDate={s.selectedDate}
        laborHistory={s.laborHistory}
        onSelectDate={s.selectDateAndResetEdit}
        showDatePickerModal={s.showDatePickerModal}
        onCloseDatePicker={() => s.setShowDatePickerModal(false)}
        labourState={s.labourState}
        siteActions={s.siteActions}
        expenseModalState={s.accountEntryActions.expenseModalState}
        onCloseExpenseModal={() =>
          s.accountEntryActions.setExpenseModalState((prev) => ({
            ...prev,
            visible: false,
            entryId: undefined,
          }))
        }
        receiptModalState={s.accountEntryActions.receiptModalState}
        onCloseReceiptModal={() =>
          s.accountEntryActions.setReceiptModalState((prev) => ({
            ...prev,
            visible: false,
            entryId: undefined,
          }))
        }
        accountEntryToDelete={s.accountEntryActions.accountEntryToDelete}
        onClearAccountEntryToDelete={() => s.accountEntryActions.setAccountEntryToDelete(null)}
        onDeleteAccountEntry={s.siteAccounts.deleteEntry}
        settlementToReverse={s.accountEntryActions.settlementToReverse}
        onClearSettlementToReverse={() => s.accountEntryActions.setSettlementToReverse(null)}
        refetchBudget={s.refetchBudget}
        refetchLabor={s.refetchLabor}
      />
    </ScreenWrapper>
  );
}
