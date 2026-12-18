import React from 'react';
import { Pressable, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { Money } from '@/components/ui/Money';
import { cn } from '@/lib/utils';

interface ExpenseSummaryCardProps {
  totalAmount: number;
  thisMonthAmount: number;
  pendingAmount: number;
  activeSites: number;
  isThisMonthSelected?: boolean;
  isPendingSelected?: boolean;
  onPressThisMonth?: () => void;
  onPressPending?: () => void;
  onPressTotal?: () => void;
}

export function ExpenseSummaryCard({
  totalAmount,
  thisMonthAmount,
  pendingAmount,
  activeSites,
  isThisMonthSelected,
  isPendingSelected,
  onPressThisMonth,
  onPressPending,
  onPressTotal,
}: ExpenseSummaryCardProps) {
  return (
    <Card className="p-mdl mb-lg shadow-md gap-0">
      <View className="flex-row justify-between items-start mb-md">
        <Pressable
          onPress={onPressTotal}
          className="gap-xs active:opacity-pressed"
        >
          <Text className="text-label font-bold text-foreground-secondary tracking-wider uppercase">
            TOTAL EXPENSES
          </Text>
          <Money
            amount={totalAmount}
            className="text-3xl font-bold text-foreground tracking-tight"
          />
        </Pressable>
        <View className="flex-row items-center gap-xs bg-brand-bg px-2.5 py-1 rounded-full">
          <AppIcon name="site" size={IconSizes.xs} tone="brand" />
          <Text className="text-caption font-bold text-brand">{activeSites} Sites</Text>
        </View>
      </View>

      <View className="flex-row justify-between bg-background rounded-card p-1.5 border border-border">
        <Pressable
          className={cn(
            'flex-1 py-2.5 px-3.5 rounded-md active:opacity-pressed',
            isThisMonthSelected && 'bg-surface border border-brand shadow-sm'
          )}
          onPress={onPressThisMonth}
        >
          <View className="flex-row items-center mb-xs gap-1.5">
            <AppIcon
              name="calendar"
              size={IconSizes.xs}
              tone={isThisMonthSelected ? 'brand' : 'secondary'}
            />
            <Text
              className={cn(
                'text-caption font-semibold',
                isThisMonthSelected ? 'text-brand font-bold' : 'text-foreground-secondary'
              )}
            >
              This Month
            </Text>
            {isThisMonthSelected ? (
              <View className="w-1.5 h-1.5 rounded-full bg-brand ml-0.5" />
            ) : null}
          </View>
          <Money
            amount={thisMonthAmount}
            className={cn(
              'text-financial-medium',
              isThisMonthSelected ? 'text-brand' : 'text-foreground'
            )}
          />
        </Pressable>

        <View className="w-px bg-border my-xs" />

        <Pressable
          className={cn(
            'flex-1 py-2.5 px-3.5 rounded-md active:opacity-pressed',
            isPendingSelected && 'bg-surface border border-error shadow-sm'
          )}
          onPress={onPressPending}
        >
          <View className="flex-row items-center mb-xs gap-1.5">
            <AppIcon
              name="pending"
              size={IconSizes.xs}
              tone={isPendingSelected ? 'error' : 'secondary'}
            />
            <Text
              className={cn(
                'text-caption font-semibold',
                isPendingSelected ? 'text-error font-bold' : 'text-foreground-secondary'
              )}
            >
              Pending
            </Text>
            {isPendingSelected ? (
              <View className="w-1.5 h-1.5 rounded-full bg-error ml-0.5" />
            ) : null}
          </View>
          <Money amount={pendingAmount} className="text-financial-medium text-error" />
        </Pressable>
      </View>
    </Card>
  );
}
