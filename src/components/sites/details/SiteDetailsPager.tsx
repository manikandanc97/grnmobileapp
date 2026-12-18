import React, { type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { SiteOverviewTab } from '@/components/sites/details/SiteOverviewTab';
import { SiteLabourTab } from '@/components/sites/details/SiteLabourTab';
import { SiteAccountsTab, type AccountsSubTab } from '@/components/sites/details/SiteAccountsTab';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { Button } from '@/components/ui/Button';
import type { SiteItem } from '@/types/dashboard';
import type { BudgetSummary } from '@/lib/finance';
import type { SiteLaborDailyRow } from '@/types/database';
import type { SiteTab } from '@/hooks/useSiteDetailsPager';
import type { useSiteAccounts } from '@/hooks/useSiteAccounts';
import type { useSiteLabourState } from '@/hooks/useSiteLabourState';
import type { useSiteActions } from '@/hooks/useSiteActions';
import type { useSiteAccountEntryActions } from '@/hooks/useSiteAccountEntryActions';

interface SiteDetailsPagerProps {
  site: SiteItem;
  pagerWidth: number;
  pagerRef: React.RefObject<ComponentRef<typeof Animated.ScrollView> | null>;
  scrollHandler: ReturnType<typeof import('@/hooks/useSiteDetailsPager').useSiteDetailsPager>['scrollHandler'];
  syncTabFromOffset: (x: number) => void;
  handleSelectTab: (tab: SiteTab) => void;
  budgetSummary: BudgetSummary | null;
  budgetLoading: boolean;
  siteActions: ReturnType<typeof useSiteActions>;
  siteAccounts: ReturnType<typeof useSiteAccounts>;
  accountsSubTab: AccountsSubTab;
  setAccountsSubTab: (next: AccountsSubTab) => void;
  weeklyExportSheetVisible: boolean;
  setWeeklyExportSheetVisible: (visible: boolean) => void;
  canExportWeekly: boolean;
  setCanExportWeekly: (canExport: boolean) => void;
  accountEntryActions: ReturnType<typeof useSiteAccountEntryActions>;
  labor: SiteLaborDailyRow | null;
  laborLoading: boolean;
  laborHistory: SiteLaborDailyRow[];
  laborHistoryLoading: boolean;
  labourState: ReturnType<typeof useSiteLabourState>;
  selectedDate: string;
  dailyMetrics: { todayWorkersCount: number; todayLaborCost: number };
  onChangeDate: (days: number) => void;
  onSelectDate: (d: string) => void;
  onOpenDatePicker: () => void;
}

export function SiteDetailsPager({
  site,
  pagerWidth,
  pagerRef,
  scrollHandler,
  syncTabFromOffset,
  handleSelectTab,
  budgetSummary,
  budgetLoading,
  siteActions,
  siteAccounts,
  accountsSubTab,
  setAccountsSubTab,
  weeklyExportSheetVisible,
  setWeeklyExportSheetVisible,
  canExportWeekly,
  setCanExportWeekly,
  accountEntryActions,
  labor,
  laborLoading,
  laborHistory,
  laborHistoryLoading,
  labourState,
  selectedDate,
  dailyMetrics,
  onChangeDate,
  onSelectDate,
  onOpenDatePicker,
}: SiteDetailsPagerProps) {
  return (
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
            onChangeDate={onChangeDate}
            onSelectDate={onSelectDate}
            onOpenDatePicker={onOpenDatePicker}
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
  );
}
