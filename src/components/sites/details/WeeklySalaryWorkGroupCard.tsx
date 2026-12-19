import React from 'react';
import { Pressable, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { getWorkGroupIcon } from '@/constants/icons';
import { IconSizes } from '@/constants/theme';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { Money } from '@/components/ui/Money';
import type { SiteLaborDailyRow } from '@/services/siteLabor';
import {
  WEEKDAY_FULL_NAMES,
  formatDayDateLabel,
  getDailyCategoryBreakdowns,
  getWorkGroupCardDisplayState,
  type TradeFilter,
} from '@/lib/weeklySalaryCalculations';
import { formatCurrency, roundCurrency, sumCurrency } from '@/lib/finance';
import { cn } from '@/lib/utils';

interface SalarySummaryGridProps {
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  netSalary: number;
  excessAdvance: number;
  className?: string;
}

function SalarySummaryGrid({
  grossWages,
  advancesDeducted,
  previouslyPaid,
  netSalary,
  excessAdvance,
  className,
}: SalarySummaryGridProps) {
  const hasAdvance = advancesDeducted > 0;
  const cardState = getWorkGroupCardDisplayState({
    grossWages,
    advancesDeducted,
    previouslyPaid,
    netSalary,
    excessAdvance,
  });

  const outcomeBgClass =
    cardState.status === 'fully_paid'
      ? 'bg-success-bg/60'
      : cardState.status === 'covered_by_advances'
        ? 'bg-surface-muted'
        : 'bg-primary-bg/60';
  const outcomeLabelClass =
    cardState.status === 'fully_paid'
      ? 'text-success font-semibold'
      : cardState.status === 'covered_by_advances'
        ? 'text-foreground-secondary font-semibold'
        : 'text-primary font-semibold';
  const outcomeAmountClass =
    cardState.status === 'fully_paid'
      ? 'text-success font-bold'
      : 'text-primary font-bold';

  return (
    <View
      className={cn(
        'flex-row items-stretch bg-surface-muted rounded-md border border-border-subtle overflow-hidden',
        className,
      )}
    >
      <View className="flex-1 min-w-0 px-smd py-sm border-r border-border-subtle">
        <Text className="text-label text-foreground-secondary" numberOfLines={1}>
          Total Wages
        </Text>
        <Money
          amount={grossWages}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          className="text-financial-small font-bold text-heading mt-0.5"
        />
      </View>

      {hasAdvance ? (
        <View className="flex-1 min-w-0 px-smd py-sm border-r border-border-subtle items-center">
          <Text className="text-label text-foreground-secondary" numberOfLines={1}>
            Advance Deducted
          </Text>
          <Money
            amount={advancesDeducted}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            className="text-financial-small font-bold text-error mt-0.5"
          />
        </View>
      ) : null}

      <View className={cn('flex-1 min-w-0 px-smd py-sm items-end justify-center', outcomeBgClass)}>
        <Text className={cn('text-label', outcomeLabelClass)} numberOfLines={1}>
          {cardState.outcomeLabel}
        </Text>
        {cardState.outcomeAmount !== null ? (
          <Money
            amount={cardState.outcomeAmount}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            className={cn('text-financial-small mt-0.5', outcomeAmountClass)}
          />
        ) : null}
      </View>
    </View>
  );
}

export interface WeeklySalaryGroupData {
  key: string;
  label: string;
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  netSalary: number;
  excessAdvance: number;
}

interface WeekDateItem {
  ymd: string;
  dayIndex: number;
  dayName: string;
}

interface WeeklySalaryWorkGroupCardProps {
  group: WeeklySalaryGroupData;
  isExpanded: boolean;
  weekDates: readonly WeekDateItem[];
  recordByDate: ReadonlyMap<string, SiteLaborDailyRow>;
  todayYmd: string;
  onToggleExpand: () => void;
}

export function WeeklySalaryWorkGroupCard({
  group,
  isExpanded,
  weekDates,
  recordByDate,
  todayYmd,
  onToggleExpand,
}: WeeklySalaryWorkGroupCardProps) {
  const groupFilter = group.key as TradeFilter;

  const groupDailyRows = weekDates.map((day) => {
    const rec = recordByDate.get(day.ymd);
    const categories = getDailyCategoryBreakdowns(rec, groupFilter);
    const wages = roundCurrency(sumCurrency(categories.map((c) => c.wages)));
    return {
      ymd: day.ymd,
      dayFullName: WEEKDAY_FULL_NAMES[day.dayIndex] || day.dayName,
      dateLabel: formatDayDateLabel(day.ymd),
      wages,
      categories,
      isFuture: day.ymd > todayYmd,
    };
  });

  const activeDaysCount = groupDailyRows.filter((d) => d.wages > 0).length;
  const groupCardState = getWorkGroupCardDisplayState(group);
  const IconComponent = getWorkGroupIcon(group.label || group.key);

  return (
    <Card className="p-0 gap-0 overflow-hidden shadow-none">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${group.label} salary card`}
        accessibilityState={{ expanded: isExpanded }}
        onPress={onToggleExpand}
        className="p-card active:opacity-pressed"
      >
        <View className="flex-row items-center justify-between gap-sm">
          <View className="flex-row items-center gap-smd flex-1 min-w-0">
            <View className="w-9 h-9 rounded-sm bg-primary-bg items-center justify-center shrink-0">
              <AppIcon icon={IconComponent} size={IconSizes.sm} tone="brand" />
            </View>
            <View className="flex-1 min-w-0">
              <Text className="text-card-title font-bold text-heading" numberOfLines={1}>
                {group.label}
              </Text>
              <Text className="text-label text-foreground-secondary mt-0.5">
                {activeDaysCount > 0
                  ? `${activeDaysCount} ${activeDaysCount === 1 ? 'active day' : 'active days'}`
                  : 'No attendance'}
              </Text>
            </View>
          </View>
          <View className="w-7 h-7 rounded-full bg-surface-muted items-center justify-center shrink-0">
            <AppIcon
              name={isExpanded ? 'collapse' : 'expand'}
              size={IconSizes.sm}
              tone="secondary"
            />
          </View>
        </View>

        <SalarySummaryGrid
          grossWages={group.grossWages}
          advancesDeducted={group.advancesDeducted}
          previouslyPaid={group.previouslyPaid}
          netSalary={group.netSalary}
          excessAdvance={group.excessAdvance}
          className="mt-smd"
        />

        {groupCardState.showPartialPaidRow ? (
          <View className="mt-sm bg-success-bg/60 rounded-sm px-smd py-xs border border-border-subtle flex-row items-center justify-between">
            <Text className="text-label font-semibold text-success">Salary Paid</Text>
            <Money amount={group.previouslyPaid} className="text-label font-bold text-success" />
          </View>
        ) : null}

        {groupCardState.showRemainingAdvanceRow ? (
          <View className="mt-sm bg-warning-bg rounded-sm px-smd py-xs border border-border-subtle flex-row items-center justify-between">
            <Text className="text-label font-semibold text-warning">Advance for Next Week</Text>
            <Money amount={group.excessAdvance} className="text-label font-bold text-warning" />
          </View>
        ) : null}
      </Pressable>

      {isExpanded ? (
        <View className="border-t border-border bg-surface-muted/40 px-card py-smd gap-sm">
          {groupDailyRows.map((d) => {
            if (d.categories.length === 0) {
              return (
                <View
                  key={d.ymd}
                  className="bg-surface/70 rounded-sm border border-border-subtle px-smd py-xs flex-row items-center justify-between gap-sm"
                >
                  <Text
                    className="text-caption font-medium text-muted flex-1 min-w-0"
                    numberOfLines={1}
                  >
                    {d.dayFullName}, {d.dateLabel}
                  </Text>
                  <Text className="text-label text-muted shrink-0">
                    {d.isFuture ? 'Upcoming' : 'No attendance'}
                  </Text>
                </View>
              );
            }

            return (
              <View
                key={d.ymd}
                className="bg-surface rounded-md border border-border-subtle overflow-hidden"
              >
                <View className="bg-primary-bg/50 px-smd py-xs border-b border-border-subtle flex-row items-center justify-between gap-sm">
                  <Text
                    className="text-caption font-bold text-heading flex-1 min-w-0"
                    numberOfLines={1}
                  >
                    {d.dayFullName}, {d.dateLabel}
                  </Text>
                  <Money
                    amount={d.wages}
                    className="text-caption font-bold text-primary shrink-0 text-right"
                  />
                </View>

                <View className="px-smd">
                  {d.categories.map((cat, catIdx) => (
                    <View
                      key={cat.key}
                      className={cn(
                        'flex-row items-center justify-between gap-smd py-sm',
                        catIdx < d.categories.length - 1 && 'border-b border-border-subtle',
                      )}
                    >
                      <View className="flex-1 min-w-0">
                        <Text
                          className="text-secondary font-semibold text-foreground"
                          numberOfLines={1}
                        >
                          {cat.label}
                        </Text>
                        <Text
                          className="text-label text-foreground-secondary mt-0.5"
                          numberOfLines={1}
                        >
                          {cat.count} {cat.count === 1 ? 'worker' : 'workers'} ·{' '}
                          {cat.shifts} {cat.shifts === 1 ? 'shift' : 'shifts'} ·{' '}
                          {formatCurrency(cat.rate)}
                        </Text>
                      </View>
                      <Money
                        amount={cat.wages}
                        className="text-financial-small font-semibold text-heading shrink-0 text-right"
                      />
                    </View>
                  ))}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}
