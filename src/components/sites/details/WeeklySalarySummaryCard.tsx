import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { Button } from '@/components/ui/Button';
import { getWeeklySummaryDisplayRows } from '@/lib/weeklySalaryCalculations';
import { formatCurrency } from '@/lib/finance';
import { cn } from '@/lib/utils';

interface WeeklySalarySummaryCardProps {
  advanceSummary: Parameters<typeof getWeeklySummaryDisplayRows>[0];
  salaryButtonState: {
    status: string;
    label: string;
    loading: boolean;
    disabled: boolean;
  };
  onOpenConfirmSheet: () => void;
}

export function WeeklySalarySummaryCard({
  advanceSummary,
  salaryButtonState,
  onOpenConfirmSheet,
}: WeeklySalarySummaryCardProps) {
  return (
    <Card className="p-card gap-sm bg-surface border-border-strong shadow-none">
      <View className="flex-row items-center justify-between">
        <Text className="text-card-title font-bold text-primary">
          Weekly Salary Summary
        </Text>
      </View>
      <View className="rounded-md bg-surface-muted border border-border-subtle overflow-hidden">
        {getWeeklySummaryDisplayRows(advanceSummary).map((row, idx, arr) => {
          const isLast = idx === arr.length - 1;
          const labelToneClass =
            row.tone === 'success'
              ? 'text-success font-semibold'
              : row.tone === 'warning'
                ? 'text-warning font-semibold'
                : row.tone === 'primary'
                  ? 'text-primary font-semibold'
                  : 'text-foreground-secondary';
          const amountToneClass =
            row.tone === 'error'
              ? 'text-error font-semibold'
              : row.tone === 'success'
                ? 'text-success font-bold'
                : row.tone === 'warning'
                  ? 'text-warning font-bold'
                  : row.tone === 'primary'
                    ? 'text-primary font-bold'
                    : 'text-heading font-semibold';

          return (
            <View
              key={row.key}
              className={cn(
                'flex-row items-center justify-between px-md py-sm',
                !isLast && 'border-b border-border-subtle',
                row.tone === 'success' && 'bg-success-bg/50',
                row.tone === 'warning' && 'bg-warning-bg/70',
                row.tone === 'primary' && 'bg-primary-bg/50',
              )}
            >
              <Text className={cn('text-caption', labelToneClass)}>{row.label}</Text>
              <Text className={cn('text-financial-small tabular-nums', amountToneClass)}>
                {row.isNegative
                  ? `-${formatCurrency(row.amount)}`
                  : formatCurrency(row.amount)}
              </Text>
            </View>
          );
        })}
      </View>

      {salaryButtonState.status === 'pay_salary' ||
      salaryButtonState.status === 'paying' ? (
        <Button
          testID="weekly-salary-action-button"
          variant="primary"
          fullWidth
          title={salaryButtonState.label}
          loading={salaryButtonState.loading}
          disabled={salaryButtonState.disabled}
          icon={<AppIcon name="salary" size={IconSizes.sm} tone="onPrimary" />}
          onPress={onOpenConfirmSheet}
        />
      ) : salaryButtonState.status === 'salary_paid' ? (
        <Button
          testID="weekly-salary-action-button"
          variant="outline"
          fullWidth
          title={salaryButtonState.label}
          disabled
          icon={<AppIcon name="success" size={IconSizes.sm} tone="success" />}
          onPress={() => {}}
          className="bg-success-bg border-success/30"
          textClassName="text-success"
        />
      ) : (
        <Button
          testID="weekly-salary-action-button"
          variant="secondary"
          fullWidth
          title={salaryButtonState.label}
          disabled
          onPress={() => {}}
          textClassName="text-foreground-secondary"
        />
      )}
    </Card>
  );
}
