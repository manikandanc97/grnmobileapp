import React from 'react';
import { Pressable, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Text } from '@/components/primitives/text';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';
import { formatMonthYearLabel, formatShortDate } from '@/lib/weeklySalaryCalculations';
import { formatCurrency } from '@/lib/finance';
import { cn } from '@/lib/utils';

interface MonthWeekOption {
  weekNumber: number;
  label: string;
}

interface WeeklySalaryPeriodControlsProps {
  selectedYear: number;
  selectedMonth: number;
  isCurrentMonth: boolean;
  monthWeeks: readonly MonthWeekOption[];
  selectedWeekNumber?: number;
  fromDate: string | null;
  toDate: string | null;
  weekDaysCount: number;
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  payableTotal: number;
  excessAdvance: number;
  salaryButtonStatusLabel: string;
  onShiftMonth: (delta: number) => void;
  onOpenSettings: () => void;
  onSelectWeek: (weekNumber: number) => void;
}

export function WeeklySalaryPeriodControls({
  selectedYear,
  selectedMonth,
  isCurrentMonth,
  monthWeeks,
  selectedWeekNumber,
  fromDate,
  toDate,
  weekDaysCount,
  grossWages,
  advancesDeducted,
  previouslyPaid,
  payableTotal,
  excessAdvance,
  salaryButtonStatusLabel,
  onShiftMonth,
  onOpenSettings,
  onSelectWeek,
}: WeeklySalaryPeriodControlsProps) {
  return (
    <>
      {/* Month Navigation + Settings Icon */}
      <View className="flex-row items-center gap-sm">
        <View className="flex-1 flex-row items-center bg-surface rounded-md border border-border min-h-touch-min px-xs">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            hitSlop={6}
            onPress={() => onShiftMonth(-1)}
            className="w-10 h-10 items-center justify-center rounded-sm active:opacity-pressed"
          >
            <AppIcon name="prev" size={IconSizes.md} tone="brand" />
          </Pressable>
          <View className="flex-1 flex-row items-center justify-center gap-xs min-w-0 px-xs">
            <Text className="text-secondary font-bold text-heading" numberOfLines={1}>
              {formatMonthYearLabel(selectedYear, selectedMonth)}
            </Text>
            {isCurrentMonth ? (
              <View className="bg-brand-bg px-sm py-0.5 rounded-full">
                <Text className="text-label font-bold text-brand">Current</Text>
              </View>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            hitSlop={6}
            onPress={() => onShiftMonth(1)}
            className="w-10 h-10 items-center justify-center rounded-sm active:opacity-pressed"
          >
            <AppIcon name="next" size={IconSizes.md} tone="brand" />
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Weekly salary settings"
          onPress={onOpenSettings}
          className="w-12 min-h-touch-min rounded-md bg-surface border border-border items-center justify-center active:opacity-pressed shrink-0"
        >
          <AppIcon name="settings" size={IconSizes.md} tone="brand" />
        </Pressable>
      </View>

      {/* Compact Equal-Width Week Selectors */}
      <View className="flex-row items-stretch gap-xs">
        {monthWeeks.map((wk) => {
          const isSelected = wk.weekNumber === selectedWeekNumber;
          return (
            <Pressable
              key={wk.weekNumber}
              accessibilityRole="button"
              accessibilityLabel={wk.label}
              accessibilityState={{ selected: isSelected }}
              onPress={() => onSelectWeek(wk.weekNumber)}
              className={cn(
                'flex-1 min-w-0 min-h-touch-min py-xs px-xs rounded-md border items-center justify-center active:opacity-pressed',
                isSelected ? 'bg-primary border-primary' : 'bg-surface border-border',
              )}
            >
              <Text
                numberOfLines={1}
                className={cn(
                  'text-label font-medium',
                  isSelected ? 'text-on-primary/80' : 'text-foreground-secondary',
                )}
              >
                Week
              </Text>
              <Text
                numberOfLines={1}
                className={cn(
                  'text-card-title font-bold leading-tight',
                  isSelected ? 'text-on-primary' : 'text-heading',
                )}
              >
                {wk.weekNumber}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Selected Date Range */}
      {fromDate && toDate ? (
        <View className="flex-row items-center justify-between bg-surface-muted rounded-sm px-smd py-xs border border-border-subtle">
          <View className="flex-row items-center gap-sm">
            <AppIcon name="calendar" size={IconSizes.sm} tone="brand" />
            <Text className="text-caption font-semibold text-heading">
              {formatShortDate(fromDate)} – {formatShortDate(toDate)}
            </Text>
          </View>
          <View className="flex-row items-center gap-xs">
            <View className="bg-surface px-sm py-0.5 rounded-full border border-border-subtle">
              <Text className="text-label font-semibold text-foreground-secondary">
                {weekDaysCount} {weekDaysCount === 1 ? 'day' : 'days'}
              </Text>
            </View>
            <HelpInfoButton
              helpId="salary.weekly_overview"
              calculation={
                {
                  heading: 'Weekly Salary Breakdown',
                  formula: 'Salary to Pay = max(0, Total Wages − Advance Deducted − Salary Paid)',
                  rows: [
                    { label: 'Total Wages', value: formatCurrency(grossWages) },
                    {
                      label: 'Advance Deducted',
                      value: formatCurrency(advancesDeducted),
                      operator: '−',
                    },
                    {
                      label: 'Salary Paid',
                      value: formatCurrency(previouslyPaid),
                      operator: '−',
                    },
                    {
                      label: 'Salary to Pay',
                      value: formatCurrency(payableTotal),
                      operator: '=',
                      isResult: true,
                    },
                  ],
                  note:
                    excessAdvance > 0
                      ? `Remaining Advance carrying forward: ${formatCurrency(excessAdvance)}`
                      : `Button status: ${salaryButtonStatusLabel}`,
                } satisfies HelpCalculationData
              }
              accessibilityLabel="Help for Weekly Salary calculation"
            />
          </View>
        </View>
      ) : null}
    </>
  );
}
