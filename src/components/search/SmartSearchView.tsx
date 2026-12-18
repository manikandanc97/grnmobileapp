import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Pressable,
  FlatList,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { SiteAccountEntryDetailsSheet } from '@/components/sites/details/SiteAccountEntryDetailsSheet';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SearchBar } from '@/components/ui/SearchBar';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { Button } from '@/components/ui/Button';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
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
import { cn } from '@/lib/utils';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';
import { PERIOD_OPTIONS, useSmartSearchData } from '@/hooks/useSmartSearchData';
import { SmartSearchResultRow } from './SmartSearchResultRow';

export interface SmartSearchViewProps {
  showBack?: boolean;
  siteId?: string;
}

export function SmartSearchView({ showBack = false, siteId }: SmartSearchViewProps) {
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
                onPress={() => setPickingDateFor('start')}
                className="flex-1 flex-row items-center justify-center gap-1.5 h-touch-compact rounded-sm bg-surface border border-border active:opacity-75"
              >
                <AppIcon name="calendar" size={IconSizes.xs} tone="brand" />
                <Text className="text-caption font-semibold text-foreground">From: {customStart}</Text>
              </Pressable>
              <Pressable
                onPress={() => setPickingDateFor('end')}
                className="flex-1 flex-row items-center justify-center gap-1.5 h-touch-compact rounded-sm bg-surface border border-border active:opacity-75"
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

      {/* Read-only Entry Details Popup */}
      <SiteAccountEntryDetailsSheet
        visible={Boolean(selectedEntry)}
        item={
          selectedEntry
            ? ({
                id: selectedEntry.id,
                source: selectedEntry.id.startsWith('site_labor_daily:')
                  ? 'site_labor_daily'
                  : selectedEntry.id.startsWith('materials:')
                    ? 'materials'
                    : 'expenses',
                sourceId: selectedEntry.id.includes(':')
                  ? selectedEntry.id.slice(selectedEntry.id.indexOf(':') + 1)
                  : selectedEntry.id,
                siteId: selectedEntry.siteId,
                ownerId: selectedEntry.ownerId,
                date: selectedEntry.date,
                description: selectedEntry.description,
                entryKind: selectedEntry.entryKind,
                entryMode:
                  selectedEntry.quantity !== null && selectedEntry.rate !== null
                    ? 'quantity_rate'
                    : 'lump_sum',
                quantity: selectedEntry.quantity,
                unit: selectedEntry.unit,
                rate: selectedEntry.rate,
                amount: selectedEntry.amount,
                supplierName: selectedEntry.sellerName,
                category: null,
                cashImpact: 'none',
                cashAmount: 0,
                costImpact: selectedEntry.amount,
                isHistoricalLegacy: selectedEntry.id.startsWith('materials:') || selectedEntry.id.startsWith('site_labor_daily:'),
                deduplicatedReason: null,
              } satisfies UnifiedLedgerItem)
            : null
        }
        siteName={selectedEntry?.siteName}
        readOnly
        onClose={() => setSelectedEntry(null)}
      />

      {/* Export Format Selection Popup */}
      <BottomSheetModal
        visible={exportModalVisible}
        title="Export Report"
        onClose={() => setExportModalVisible(false)}
        closeAccessibilityLabel="Close export options"
        dismissible={!exporting}
        dismissOnBackdropPress={!exporting}
      >
        <View className="gap-md pb-sm">
          <Text className="text-secondary text-foreground-secondary">
            {searchResult.matchingCount}{' '}
            {searchResult.matchingCount === 1 ? 'entry' : 'entries'} • Total:{' '}
            {formatCurrency(searchResult.totalAmount)}
          </Text>
          <Text variant="muted" className="text-center text-foreground-secondary -mt-xs">
            Includes only records matching your active search and filters.
          </Text>
          <View className="flex-row gap-sm">
            <Button
              title={exporting ? 'Preparing...' : 'Export PDF'}
              variant="outline"
              onPress={() => void handleExport('pdf')}
              disabled={exporting}
              icon={<AppIcon name="exportPdf" size={IconSizes.sm} tone="brand" />}
              className="flex-1"
            />
            <Button
              title={exporting ? 'Preparing...' : 'Export Excel'}
              onPress={() => void handleExport('xlsx')}
              disabled={exporting}
              icon={<AppIcon name="exportExcel" size={IconSizes.sm} tone="onPrimary" />}
              className="flex-1"
            />
          </View>
        </View>
      </BottomSheetModal>

      {/* Custom Date Picker Modal */}
      <BottomSheetModal
        visible={Boolean(pickingDateFor)}
        title={pickingDateFor === 'start' ? 'Select Start Date' : 'Select End Date'}
        onClose={() => setPickingDateFor(null)}
        closeAccessibilityLabel="Close date picker"
        maxHeight="85%"
        keyboardAware={false}
      >
        <View className="py-sm">
          <DateTimePicker
            mode="single"
            date={dayjs(pickingDateFor === 'start' ? customStart : customEnd).toDate()}
            onChange={(p) => {
              if (p.date) {
                const formatted = dayjs(p.date).format('YYYY-MM-DD');
                if (pickingDateFor === 'start') setCustomStart(formatted);
                else setCustomEnd(formatted);
                setPickingDateFor(null);
              }
            }}
            styles={datePickerStyles}
          />
        </View>
        <View className="pt-sm">
          <Button
            title="Done"
            onPress={() => setPickingDateFor(null)}
            icon={<AppIcon name="confirm" size={IconSizes.sm} tone="onPrimary" />}
            fullWidth
          />
        </View>
      </BottomSheetModal>

      {/* Period Select Modal */}
      <BottomSheetModal
        visible={periodModalVisible}
        title="Select Period"
        onClose={() => setPeriodModalVisible(false)}
        closeAccessibilityLabel="Close period selector"
      >
        {PERIOD_OPTIONS.map((opt) => {
          const active = opt.key === period;
          return (
            <Pressable
              key={opt.key}
              accessibilityRole="button"
              onPress={() => {
                setPeriod(opt.key);
                setPeriodModalVisible(false);
              }}
              className={cn(
                'flex-row items-center justify-between min-h-touch-min py-smd px-smd rounded-md mb-xs active:opacity-75',
                active && 'bg-brand-bg'
              )}
            >
              <Text
                className={cn(
                  'text-card-title text-foreground',
                  active && 'text-brand font-bold'
                )}
              >
                {opt.label}
              </Text>
              {active && <AppIcon name="check" size={IconSizes.md} tone="brand" />}
            </Pressable>
          );
        })}
      </BottomSheetModal>
    </ScreenWrapper>
  );
}
