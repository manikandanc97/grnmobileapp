import React from 'react';
import { Pressable, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { getWorkGroupIcon } from '@/constants/icons';
import { ButtonTokens, IconSizes } from '@/constants/theme';
import {
  WORKER_ROLES,
  getRecordRoleCount,
  getRecordRoleRateOrDefault,
  readCustomWorkEntries,
  getCustomWorkShifts,
  getCustomWorkShiftSummary,
} from '@/services/siteLabor';
import { getRecordRoleShifts, getLaborShiftSummary } from '@/lib/laborShifts';
import { formatDateHuman } from '@/lib/dateUtils';
import { formatCurrency } from '@/lib/finance';
import { SiteLaborDailyRow } from '@/types/database';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { DateSelectorBar } from '@/components/ui/DateSelectorBar';
import { EmptyState } from '@/components/ui/EmptyState';
import { Money } from '@/components/ui/Money';
import { LabourIllustration } from '@/components/labor/LabourIllustration';
import { SiteLabourTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';

interface SiteLabourTabProps {
  selectedDate: string;
  labor: SiteLaborDailyRow | null | undefined;
  laborLoading: boolean;
  history?: SiteLaborDailyRow[];
  historyLoading?: boolean;
  isSiteReadOnly?: boolean;
  cachedRecentRates: any | null;
  todayWorkersCount: number;
  todayLaborCost: number;
  onChangeDate: (days: number) => void;
  onSelectDate?: (dateStr: string) => void;
  onOpenDatePicker: () => void;
  onOpenAddModal?: () => void;
  onRequestDeleteLabor?: (record: SiteLaborDailyRow) => void;
}

interface LabourRowProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  count: number;
  amount: number;
}

function LabourRow({ icon, title, subtitle, count, amount }: LabourRowProps) {
  return (
    <View className="flex-row items-center px-md py-smd border-b border-border-subtle">
      <View className="flex-1 flex-row items-center gap-sm min-w-0">
        <View className="w-8 h-8 rounded-sm bg-background items-center justify-center">
          {icon}
        </View>
        <View className="flex-1 min-w-0">
          <Text className="text-secondary font-bold text-foreground" numberOfLines={1}>
            {title}
          </Text>
          <Text className="text-label font-normal text-foreground-secondary" numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
      </View>
      <Text className="w-14 text-center text-secondary font-bold text-foreground">
        {count}
      </Text>
      <Money
        amount={amount}
        className="w-24 text-right text-secondary font-bold text-foreground"
      />
    </View>
  );
}

export const SiteLabourTab = React.memo(function SiteLabourTab({
  selectedDate,
  labor,
  laborLoading,
  isSiteReadOnly = false,
  cachedRecentRates,
  todayWorkersCount,
  todayLaborCost,
  onChangeDate,
  onOpenDatePicker,
  onOpenAddModal,
  onRequestDeleteLabor,
}: SiteLabourTabProps) {
  const customEntries = readCustomWorkEntries(labor).filter((cw) => cw.count > 0);

  return (
    <View className="gap-md">
      <View className="flex-row items-center justify-between gap-sm">
        <Text className="text-card-title text-heading">Daily Attendance</Text>
        <HelpInfoButton
          helpId="site.labour_attendance"
          calculation={
            todayWorkersCount > 0
              ? ({
                  heading: 'Daily Wage Calculation',
                  formula: 'Daily Total = Sum of (Shifts × Daily Rate) + Fixed Amount',
                  rows: [
                    { label: 'Date', value: formatDateHuman(selectedDate) },
                    { label: 'Total Workers', value: String(todayWorkersCount) },
                    {
                      label: 'Daily Total Wages',
                      value: formatCurrency(todayLaborCost),
                      operator: '=',
                      isResult: true,
                    },
                  ],
                  note: 'Attendance calculates wages owed for Weekly Salary. It does not record a salary payment.',
                } satisfies HelpCalculationData)
              : null
          }
          accessibilityLabel="Help for Daily Labour Attendance"
        />
      </View>

      <DateSelectorBar
        selectedDate={selectedDate}
        onChangeDate={onChangeDate}
        onOpenDatePicker={onOpenDatePicker}
      />

      {laborLoading && !labor ? (
        <SiteLabourTabSkeleton />
      ) : todayWorkersCount === 0 ? (
        <Card className="p-0 gap-0">
          <EmptyState
            icon={<AppIcon name="labour" size={IconSizes.xl} tone="muted" />}
            title="No attendance recorded"
            description={`No labour attendance recorded for ${formatDateHuman(selectedDate)}.`}
          />
        </Card>
      ) : (
        <Card className="p-0 gap-0 overflow-hidden">
          <View className="flex-row bg-brand-bg px-md py-sm border-b border-border">
            <Text className="flex-1 text-caption font-bold text-brand">Work / Category</Text>
            <Text className="w-14 text-center text-caption font-bold text-brand">Count</Text>
            <Text className="w-24 text-right text-caption font-bold text-brand">Amount</Text>
          </View>

          {WORKER_ROLES.map((role) => {
            const count = getRecordRoleCount(labor, role.key);
            if (count === 0) return null;
            const rate = getRecordRoleRateOrDefault(labor, role.key, cachedRecentRates);
            const amt = getRecordRoleShifts(labor, role.key) * rate;
            return (
              <LabourRow
                key={role.key}
                icon={<LabourIllustration categoryKey={role.key} size={24} />}
                title={role.label}
                subtitle={`${getLaborShiftSummary(labor, role.key)} • ${formatCurrency(rate)}/day`}
                count={count}
                amount={amt}
              />
            );
          })}

          {customEntries.map((cw) => {
            const amt = Math.round((getCustomWorkShifts(cw) * cw.rate + Number.EPSILON) * 100) / 100;
            return (
              <LabourRow
                key={cw.key}
                icon={<AppIcon icon={getWorkGroupIcon(cw.name)} size="sm" tone="brand" />}
                title={cw.name}
                subtitle={`${getCustomWorkShiftSummary(cw)} • ${formatCurrency(cw.rate)}/day`}
                count={cw.count}
                amount={amt}
              />
            );
          })}

          <View className="flex-row items-center px-md py-smd bg-surface-muted border-t border-border">
            <Text className="flex-1 text-card-title font-bold text-foreground">Daily Total</Text>
            <Text className="w-14 text-center text-card-title font-bold text-foreground">
              {todayWorkersCount}
            </Text>
            <Money
              amount={todayLaborCost}
              className="w-24 text-right text-card-title font-bold text-brand"
            />
          </View>

          {!isSiteReadOnly && labor && (onOpenAddModal || onRequestDeleteLabor) && (
            <View className="flex-row justify-end gap-sm px-md py-sm bg-surface border-t border-border-subtle">
              {onOpenAddModal && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit day attendance"
                  className="flex-row items-center gap-xs min-h-touch-min px-smd rounded-sm bg-brand-bg active:opacity-pressed"
                  onPress={onOpenAddModal}
                >
                  <AppIcon name="edit" size={ButtonTokens.compactIconSize} tone="brand" />
                  <Text className="text-caption font-bold text-brand">Edit Day</Text>
                </Pressable>
              )}
              {onRequestDeleteLabor && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Delete day attendance"
                  className="flex-row items-center gap-xs min-h-touch-min px-smd rounded-sm bg-error-bg active:opacity-pressed"
                  onPress={() => onRequestDeleteLabor(labor)}
                >
                  <AppIcon name="delete" size={ButtonTokens.compactIconSize} tone="error" />
                  <Text className="text-caption font-bold text-error">Delete</Text>
                </Pressable>
              )}
            </View>
          )}
        </Card>
      )}
    </View>
  );
});
