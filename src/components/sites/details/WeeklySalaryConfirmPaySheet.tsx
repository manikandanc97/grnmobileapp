import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Text } from '@/components/primitives/text';
import { Button } from '@/components/ui/Button';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Money } from '@/components/ui/Money';
import {
  formatCompactWeekRangeLabel,
  type WorkGroupDeductionSummary,
} from '@/lib/weeklySalaryCalculations';
import { cn } from '@/lib/utils';

interface WeeklySalaryConfirmPaySheetProps {
  visible: boolean;
  paying: boolean;
  weekLabel?: string;
  fromDate: string;
  toDate: string;
  eligibleWorkGroups: WorkGroupDeductionSummary[];
  payableTotal: number;
  onClose: () => void;
  onConfirm: () => void;
}

export function WeeklySalaryConfirmPaySheet({
  visible,
  paying,
  weekLabel,
  fromDate,
  toDate,
  eligibleWorkGroups,
  payableTotal,
  onClose,
  onConfirm,
}: WeeklySalaryConfirmPaySheetProps) {
  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      title="Confirm Salary Payment"
      subtitle={
        weekLabel && fromDate && toDate
          ? `${weekLabel} · ${formatCompactWeekRangeLabel(fromDate, toDate)}`
          : undefined
      }
      dismissible={!paying}
      footer={
        <View className="flex-row gap-sm">
          <Button
            title="Cancel"
            variant="secondary"
            disabled={paying}
            onPress={onClose}
            icon={<AppIcon name="close" size={IconSizes.sm} tone="default" />}
            className="flex-1"
          />
          <Button
            title="Confirm"
            loading={paying}
            disabled={paying || eligibleWorkGroups.length === 0 || payableTotal <= 0}
            onPress={onConfirm}
            icon={<AppIcon name="confirm" size={IconSizes.sm} tone="onPrimary" />}
            className="flex-1"
          />
        </View>
      }
    >
      <View className="gap-md">
        <View className="bg-surface-muted rounded-md border border-border-subtle overflow-hidden">
          {eligibleWorkGroups.map((group, idx) => (
            <View
              key={group.key}
              className={cn(
                'flex-row items-center justify-between gap-sm px-md py-smd',
                idx < eligibleWorkGroups.length - 1 && 'border-b border-border-subtle',
              )}
            >
              <Text className="text-body font-semibold text-heading flex-1 min-w-0" numberOfLines={1}>
                {group.label}
              </Text>
              <Money
                amount={group.netSalary}
                className="text-financial-small font-bold text-heading shrink-0"
              />
            </View>
          ))}
          <View className="flex-row items-center justify-between gap-sm px-md py-smd bg-primary-bg/70 border-t border-border">
            <Text className="text-card-title font-bold text-primary">
              Total Payment
            </Text>
            <Money
              amount={payableTotal}
              className="text-financial-medium font-bold text-primary"
            />
          </View>
        </View>

        <Text className="text-body font-medium text-foreground-secondary text-center">
          Have you paid this amount?
        </Text>
      </View>
    </BottomSheetModal>
  );
}
