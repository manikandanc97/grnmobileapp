import React, { useCallback, useMemo, type ComponentRef } from 'react';
import {
  RefreshControl,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Card } from '@/components/primitives/card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { WeeklySalarySkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { WeeklySalarySettingsSheet } from '@/components/labor/WeeklySalarySettingsSheet';
import { WeeklySalaryExportSheet } from '@/components/labor/WeeklySalaryExportSheet';
import { useTheme } from '@/hooks/use-theme';
import { useSiteWeeklySalary } from '@/hooks/useSiteWeeklySalary';
import type { SiteLaborDailyRow } from '@/services/siteLabor';
import type { WeeklyLabourSettlementRow } from '@/types/database';
import { formatShortDate } from '@/lib/weeklySalaryCalculations';
import { formatLocalDateStr } from '@/lib/dateUtils';
import { WeeklySalaryConfirmPaySheet } from './WeeklySalaryConfirmPaySheet';
import { WeeklySalaryPeriodControls } from './WeeklySalaryPeriodControls';
import { WeeklySalaryWorkGroupCard } from './WeeklySalaryWorkGroupCard';
import { WeeklySalarySummaryCard } from './WeeklySalarySummaryCard';

export type WeeklyListRow =
  | { id: '__sticky_controls__'; type: 'sticky-controls' }
  | { id: '__weekly_body__'; type: 'weekly-body' };

interface SiteWeeklySalaryViewProps {
  siteId: string;
  siteName: string;
  siteLocation?: string | null;
  isSiteReadOnly?: boolean;
  active: boolean;
  cachedLaborHistory?: SiteLaborDailyRow[];
  cachedSettlements?: WeeklyLabourSettlementRow[];
  exportSheetVisible: boolean;
  onCloseExportSheet: () => void;
  onExportAvailabilityChange?: (canExport: boolean) => void;
  onRequestAddAttendance?: (targetDate: string | null) => void;
  summaryHeaderComponent?: React.ReactNode;
  stickyHeaderComponent?: React.ReactNode;
  onScrollOffsetChange?: (offsetY: number) => void;
  contentPaddingTop?: number;
  listRef?: React.RefObject<ComponentRef<typeof Animated.FlatList<WeeklyListRow>> | null>;
  onScroll?: ReturnType<typeof import('react-native-reanimated').useAnimatedScrollHandler>;
  onContentSizeChange?: (width: number, height: number) => void;
  onListLayout?: (event: LayoutChangeEvent) => void;
  refreshProgressViewOffset?: number;
}

const WEEKLY_LIST_ROWS_WITH_STICKY: readonly WeeklyListRow[] = [
  { id: '__sticky_controls__', type: 'sticky-controls' },
  { id: '__weekly_body__', type: 'weekly-body' },
];

const WEEKLY_LIST_ROWS_BODY_ONLY: readonly WeeklyListRow[] = [
  { id: '__weekly_body__', type: 'weekly-body' },
];

export const SiteWeeklySalaryView = React.memo(function SiteWeeklySalaryView({
  siteId,
  siteName,
  siteLocation,
  isSiteReadOnly = false,
  active,
  cachedLaborHistory,
  cachedSettlements,
  exportSheetVisible,
  onCloseExportSheet,
  onExportAvailabilityChange,
  onRequestAddAttendance,
  summaryHeaderComponent,
  stickyHeaderComponent,
  onScrollOffsetChange,
  contentPaddingTop = 0,
  listRef,
  onScroll,
  onContentSizeChange,
  onListLayout,
  refreshProgressViewOffset,
}: SiteWeeklySalaryViewProps) {
  const theme = useTheme();
  const {
    activeConfig,
    selectedYear,
    selectedMonth,
    setSelectedWeekNumber,
    expandedGroups,
    setExpandedGroups,
    toggleGroupExpanded,
    settingsSheetOpen,
    setSettingsSheetOpen,
    savingSetting,
    handleSaveSettings,
    monthWeeks,
    selectedWeek,
    weekDates,
    fromDate,
    toDate,
    hasLoadedOnce,
    loading,
    refreshing,
    error,
    exporting,
    confirmSheetOpen,
    setConfirmSheetOpen,
    paying,
    loadWeeklyData,
    onRefresh,
    shiftMonth,
    recordByDate,
    advanceSummary,
    visibleWorkGroups,
    eligibleWorkGroups,
    payableTotal,
    salaryButtonState,
    handleOpenConfirmSheet,
    handleConfirmPayment,
    handleExport,
  } = useSiteWeeklySalary({
    siteId,
    siteName,
    siteLocation,
    active,
    cachedLaborHistory,
    cachedSettlements,
    onCloseExportSheet,
    onExportAvailabilityChange,
  });

  const today = new Date();
  const todayYmd = formatLocalDateStr(today);
  const isCurrentMonth =
    selectedYear === today.getFullYear() && selectedMonth === today.getMonth();

  const targetAttendanceDate = useMemo(() => {
    if (!fromDate || !toDate || fromDate > todayYmd) return null;
    if (fromDate <= todayYmd && todayYmd <= toDate) return todayYmd;
    const eligibleDays = weekDates.filter((d) => d.ymd <= todayYmd);
    return eligibleDays.length > 0 ? eligibleDays[eligibleDays.length - 1].ymd : null;
  }, [fromDate, toDate, todayYmd, weekDates]);

  const canRecordAttendanceForWeek =
    hasLoadedOnce &&
    !loading &&
    !error &&
    !isSiteReadOnly &&
    visibleWorkGroups.length === 0 &&
    advanceSummary.grossWages === 0 &&
    advanceSummary.previouslyPaid === 0 &&
    Boolean(targetAttendanceDate) &&
    Boolean(onRequestAddAttendance);

  const handleAddAttendance = useCallback(() => {
    if (!targetAttendanceDate || !onRequestAddAttendance) return;
    onRequestAddAttendance(targetAttendanceDate);
  }, [targetAttendanceDate, onRequestAddAttendance]);

  const hasStickyControls = Boolean(stickyHeaderComponent);
  const listRows = useMemo(
    () => (hasStickyControls ? WEEKLY_LIST_ROWS_WITH_STICKY : WEEKLY_LIST_ROWS_BODY_ONLY),
    [hasStickyControls],
  );

  const handleListScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      onScrollOffsetChange?.(event.nativeEvent.contentOffset.y);
    },
    [onScrollOffsetChange],
  );

  const renderListHeader = useCallback(() => {
    if (!summaryHeaderComponent) {
      return null;
    }
    return (
      <View collapsable={false} className="px-screen-x pt-smd pb-0">
        {summaryHeaderComponent}
      </View>
    );
  }, [summaryHeaderComponent]);

  const renderWeeklyBody = () => (
    <View className="px-screen-x pt-md">
      {loading && !refreshing && !hasLoadedOnce ? (
        <WeeklySalarySkeleton />
      ) : error ? (
        <View className="bg-surface rounded-card border border-border p-sm">
          <ErrorState
            title="Unable to load weekly salary"
            message={error}
            onRetry={() => void loadWeeklyData()}
          />
        </View>
      ) : (
        <View className="gap-smd">
          <WeeklySalaryPeriodControls
            selectedYear={selectedYear}
            selectedMonth={selectedMonth}
            isCurrentMonth={isCurrentMonth}
            monthWeeks={monthWeeks}
            selectedWeekNumber={selectedWeek?.weekNumber}
            fromDate={fromDate}
            toDate={toDate}
            weekDaysCount={weekDates.length}
            grossWages={advanceSummary.grossWages}
            advancesDeducted={advanceSummary.advancesDeducted}
            previouslyPaid={advanceSummary.previouslyPaid}
            payableTotal={payableTotal}
            excessAdvance={advanceSummary.excessAdvance}
            salaryButtonStatusLabel={salaryButtonState.label}
            onShiftMonth={shiftMonth}
            onOpenSettings={() => setSettingsSheetOpen(true)}
            onSelectWeek={(weekNumber) => {
              setSelectedWeekNumber(weekNumber);
              setExpandedGroups({});
            }}
          />

          {visibleWorkGroups.length === 0 ? (
            <Card className="p-0 gap-0 shadow-none">
              <EmptyState
                icon={<AppIcon name="calendar" size={IconSizes.xl} tone="muted" />}
                title="No weekly labour recorded"
                description="No attendance or advances found for the selected week."
                actionLabel={canRecordAttendanceForWeek ? 'Add Attendance' : undefined}
                onAction={canRecordAttendanceForWeek ? handleAddAttendance : undefined}
              />
            </Card>
          ) : (
            visibleWorkGroups.map((group) => (
              <WeeklySalaryWorkGroupCard
                key={group.key}
                group={group}
                isExpanded={Boolean(expandedGroups[group.key])}
                weekDates={weekDates}
                recordByDate={recordByDate}
                todayYmd={todayYmd}
                onToggleExpand={() => toggleGroupExpanded(group.key)}
              />
            ))
          )}

          <WeeklySalarySummaryCard
            advanceSummary={advanceSummary}
            salaryButtonState={salaryButtonState}
            onOpenConfirmSheet={handleOpenConfirmSheet}
          />
        </View>
      )}
    </View>
  );

  const weeklyKeyExtractor = useCallback((row: WeeklyListRow) => row.id, []);

  const renderWeeklyItem = useCallback(
    ({ item }: { item: WeeklyListRow }) => {
      if (item.type === 'sticky-controls') {
        return (
          <View collapsable={false} className="bg-background z-10">
            {stickyHeaderComponent}
          </View>
        );
      }
      return renderWeeklyBody();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stickyHeaderComponent, loading, refreshing, hasLoadedOnce, error, selectedYear, selectedMonth, isCurrentMonth, monthWeeks, selectedWeek, fromDate, toDate, weekDates, advanceSummary, payableTotal, salaryButtonState, visibleWorkGroups, expandedGroups, recordByDate, todayYmd, canRecordAttendanceForWeek],
  );

  const contentContainerStyle = useMemo(
    () => ({
      paddingTop: contentPaddingTop,
      paddingBottom: 48,
    }),
    [contentPaddingTop],
  );

  return (
    <View className="flex-1">
      <Animated.FlatList
        ref={listRef}
        data={listRows}
        keyExtractor={weeklyKeyExtractor}
        renderItem={renderWeeklyItem}
        ListHeaderComponent={summaryHeaderComponent ? renderListHeader : undefined}
        stickyHeaderIndices={hasStickyControls ? [summaryHeaderComponent ? 1 : 0] : undefined}
        onScroll={onScroll ?? (onScrollOffsetChange ? handleListScroll : undefined)}
        onContentSizeChange={onContentSizeChange}
        onLayout={onListLayout}
        scrollEventThrottle={16}
        removeClippedSubviews={false}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="none"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={contentContainerStyle}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            progressViewOffset={refreshProgressViewOffset}
            tintColor={theme.brand}
            colors={[theme.brand]}
          />
        }
      />

      <WeeklySalarySettingsSheet
        visible={settingsSheetOpen}
        siteName={siteName}
        initialPreset={activeConfig.weekPreset}
        initialStartWeekday={activeConfig.startWeekday}
        initialEndWeekday={activeConfig.endWeekday}
        saving={savingSetting}
        onClose={() => setSettingsSheetOpen(false)}
        onSave={handleSaveSettings}
      />

      <WeeklySalaryExportSheet
        visible={exportSheetVisible}
        siteName={siteName}
        weekRangeLabel={
          selectedWeek && fromDate && toDate
            ? `${selectedWeek.label} (${formatShortDate(fromDate)} – ${formatShortDate(toDate)})`
            : 'Weekly Report'
        }
        workFilterLabel="All Works"
        totalWages={advanceSummary.grossWages}
        advancesDeducted={advanceSummary.advancesDeducted}
        salaryToPay={advanceSummary.netSalary}
        exporting={exporting}
        onClose={onCloseExportSheet}
        onExport={(fmt) => void handleExport(fmt)}
      />

      <WeeklySalaryConfirmPaySheet
        visible={confirmSheetOpen}
        paying={paying}
        weekLabel={selectedWeek?.label}
        fromDate={fromDate}
        toDate={toDate}
        eligibleWorkGroups={eligibleWorkGroups}
        payableTotal={payableTotal}
        onClose={() => {
          if (!paying) setConfirmSheetOpen(false);
        }}
        onConfirm={() => void handleConfirmPayment()}
      />
    </View>
  );
});
