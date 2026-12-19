import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Pressable,
  FlatList,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { SiteAccountEntryDetailsSheet } from '@/components/sites/details/SiteAccountEntryDetailsSheet';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SearchBar } from '@/components/ui/SearchBar';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { Button } from '@/components/ui/Button';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { Money } from '@/components/ui/Money';
import { SkeletonBlock, SkeletonText } from '@/components/ui/LoadingSkeleton';
import { SearchResultsSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { formatCurrency } from '@/lib/finance';
import { formatLocalDateStr } from '@/lib/dateUtils';
import type { ReportListItem } from '@/lib/smartSearch';
import { useTheme } from '@/hooks/use-theme';
import { IconSizes, Radius } from '@/constants/theme';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';
import { PERIOD_OPTIONS, useSmartSearchData } from '@/hooks/useSmartSearchData';
import { SmartSearchResultRow } from './SmartSearchResultRow';
import {
  SmartSearchModals,
  toSmartSearchLedgerItem,
} from './SmartSearchModals';

export interface SmartSearchViewProps {
  showBack?: boolean;
  siteId?: string;
}

export function SmartSearchView({ showBack = false, siteId }: SmartSearchViewProps) {
  const router = useRouter();
  const theme = useTheme();
  const [periodModalVisible, setPeriodModalVisible] = useState(false);
  const [pickingDateFor, setPickingDateFor] = useState<'start' | 'end' | null>(null);

  const {
    sites,
    query,
    setQuery,
    debouncedQuery,
    selectedSiteId,
    setSelectedSiteId,
    period,
    setPeriod,
    customStart,
    setCustomStart,
    customEnd,
    setCustomEnd,
    loading,
    refreshing,
    effectiveSearchError,
    loadLedgerData,
    onRefresh,
    searchResult,
    groupedListItems,
    loadMoreResults,
    currentPeriodLabel,
    selectedEntry,
    setSelectedEntry,
    exportModalVisible,
    setExportModalVisible,
    exporting,
    handleExport,
  } = useSmartSearchData(siteId);

  const todayDateStr = formatLocalDateStr(new Date());
  const yesterdayDateStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return formatLocalDateStr(d);
  }, []);

  const canNavigateToSelectedSite = Boolean(
    selectedEntry?.siteId &&
      !siteId &&
      sites.some((s) => s.id === selectedEntry.siteId),
  );

  const searchKeyExtractor = useCallback((item: ReportListItem) => item.id, []);

  const renderSearchItem = useCallback(
    ({ item }: { item: ReportListItem }) => (
      <SmartSearchResultRow
        item={item}
        todayDateStr={todayDateStr}
        yesterdayDateStr={yesterdayDateStr}
        onSelectEntry={setSelectedEntry}
      />
    ),
    [todayDateStr, yesterdayDateStr, setSelectedEntry],
  );

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Reports"
        subtitle="Expenses, materials & daily labour across sites"
        showBack={showBack}
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <View className="px-screen-x py-sm gap-sm bg-background border-b border-border">
          <SearchBar
            value={query}
            onChangeText={setQuery}
            placeholder="Search description, seller, or site..."
            onClear={() => setQuery('')}
          />

          <View className="flex-row items-center gap-sm">
            <View className="flex-1">
              <SiteSelectorBar
                sites={sites}
                selectedSiteId={selectedSiteId}
                onSelectSite={setSelectedSiteId}
                allowAll={true}
                allLabel="All Sites"
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Select period, currently ${currentPeriodLabel}`}
              onPress={() => setPeriodModalVisible(true)}
              className="flex-row items-center gap-1.5 px-smd h-touch-min rounded-md bg-surface border border-border active:opacity-75"
            >
              <AppIcon name="calendar" size={IconSizes.sm} tone="brand" />
              <Text className="text-caption font-bold text-foreground">{currentPeriodLabel}</Text>
              <AppIcon name="expand" size={IconSizes.sm} tone="brand" />
            </Pressable>
          </View>

          {period === 'custom' && (
            <View className="flex-row gap-sm">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Select start date, currently ${customStart}`}
                onPress={() => setPickingDateFor('start')}
                className="flex-1 flex-row items-center justify-center gap-1.5 min-h-touch-min rounded-sm bg-surface border border-border active:opacity-75"
              >
                <AppIcon name="calendar" size={IconSizes.xs} tone="brand" />
                <Text className="text-caption font-semibold text-foreground">From: {customStart}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Select end date, currently ${customEnd}`}
                onPress={() => setPickingDateFor('end')}
                className="flex-1 flex-row items-center justify-center gap-1.5 min-h-touch-min rounded-sm bg-surface border border-border active:opacity-75"
              >
                <AppIcon name="calendar" size={IconSizes.xs} tone="brand" />
                <Text className="text-caption font-semibold text-foreground">To: {customEnd}</Text>
              </Pressable>
            </View>
          )}
        </View>

        <View className="flex-1">
          {loading && !refreshing ? (
            <SearchResultsSkeleton count={5} />
          ) : effectiveSearchError ? (
            <ErrorState
              title="Unable to load reports"
              message={effectiveSearchError}
              onRetry={() => void loadLedgerData(true)}
            />
          ) : (
            <FlatList
              data={groupedListItems}
              keyExtractor={searchKeyExtractor}
              initialNumToRender={12}
              maxToRenderPerBatch={10}
              windowSize={5}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerClassName="px-screen-x pt-xs pb-lg gap-sm"
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={theme.primary}
                  colors={[theme.primary]}
                />
              }
              onEndReached={loadMoreResults}
              onEndReachedThreshold={0.4}
              renderItem={renderSearchItem}
              ListEmptyComponent={
                <EmptyState
                  title="No matching records"
                  description={
                    debouncedQuery
                      ? `No records matched "${debouncedQuery}".`
                      : 'Try adjusting your search or site/date filters.'
                  }
                />
              }
            />
          )}
        </View>

        <BottomActionBar aboveTabBar className="items-center justify-between">
          <View className="flex-1 min-w-0">
            {loading && !refreshing ? (
              <View className="gap-1.5">
                <SkeletonBlock width={120} height={24} borderRadius={Radius.xs} />
                <SkeletonText width={96} height={12} />
              </View>
            ) : (
              <>
                <Money
                  amount={searchResult.totalAmount}
                  className="text-financial-large font-bold text-brand"
                />
                <View className="flex-row items-center gap-xs">
                  <Text className="text-caption text-foreground-secondary shrink" numberOfLines={1}>
                    Total · {searchResult.matchingCount}{' '}
                    {searchResult.matchingCount === 1 ? 'entry' : 'entries'}
                  </Text>
                  <HelpInfoButton
                    helpId="reports.filters_and_export"
                    calculation={
                      {
                        heading: 'Filtered Report Scope',
                        formula: 'Filtered Total = Sum of matching entries',
                        rows: [
                          {
                            label: 'Site Scope',
                            value:
                              selectedSiteId === 'all'
                                ? 'All Sites'
                                : sites.find((s) => s.id === selectedSiteId)?.name ?? 'Selected Site',
                          },
                          {
                            label: 'Period',
                            value:
                              PERIOD_OPTIONS.find((p) => p.key === period)?.label ?? 'All Time',
                          },
                          {
                            label: 'Matching Records',
                            value: String(searchResult.matchingCount),
                          },
                          {
                            label: 'Filtered Total',
                            value: formatCurrency(searchResult.totalAmount),
                            operator: '=',
                            isResult: true,
                          },
                        ],
                      } satisfies HelpCalculationData
                    }
                    accessibilityLabel="Help for Reports totals and export scope"
                  />
                </View>
              </>
            )}
          </View>
          <Button
            title="Export"
            variant="primary"
            onPress={() => setExportModalVisible(true)}
            disabled={loading || searchResult.matchingCount === 0}
            icon={<AppIcon name="exportPdf" size={IconSizes.sm} tone="onPrimary" />}
            className="shrink-0"
          />
        </BottomActionBar>
      </KeyboardAvoidingView>

      <SiteAccountEntryDetailsSheet
        visible={Boolean(selectedEntry)}
        item={toSmartSearchLedgerItem(selectedEntry)}
        siteName={selectedEntry?.siteName}
        readOnly
        onGoToSite={
          canNavigateToSelectedSite
            ? (targetSiteId) =>
                safePush(router, {
                  pathname: '/(app)/sites/[id]',
                  params: { id: targetSiteId, from: 'reports' },
                })
            : undefined
        }
        onClose={() => setSelectedEntry(null)}
      />

      <SmartSearchModals
        exportModalVisible={exportModalVisible}
        onCloseExportModal={() => setExportModalVisible(false)}
        exporting={exporting}
        matchingCount={searchResult.matchingCount}
        totalAmount={searchResult.totalAmount}
        onExport={(fmt) => void handleExport(fmt)}
        pickingDateFor={pickingDateFor}
        onCloseDatePicker={() => setPickingDateFor(null)}
        customStart={customStart}
        customEnd={customEnd}
        onSelectCustomStart={setCustomStart}
        onSelectCustomEnd={setCustomEnd}
        periodModalVisible={periodModalVisible}
        onClosePeriodModal={() => setPeriodModalVisible(false)}
        period={period}
        onSelectPeriod={setPeriod}
      />
    </ScreenWrapper>
  );
}
