import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { AppIcon, type IconTone } from '@/components/ui/AppIcon';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/primitives/text';
import type { AppIconName } from '@/constants/icons';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';

export type HomeQuickActionType = 'expense' | 'receipt' | 'attendance';

interface QuickActionConfig {
  type: HomeQuickActionType;
  label: string;
  accessibilityLabel: string;
  testID: string;
  icon: AppIconName;
  iconTone: IconTone;
  badgeClassName: string;
}

const QUICK_ACTIONS: readonly QuickActionConfig[] = [
  {
    type: 'expense',
    label: 'Add Expense',
    accessibilityLabel: 'Quick action: Add Expense',
    testID: 'quick-action-add-expense',
    icon: 'expense',
    iconTone: 'error',
    badgeClassName: 'bg-error-bg',
  },
  {
    type: 'receipt',
    label: 'Receive Money',
    accessibilityLabel: 'Quick action: Receive Money',
    testID: 'quick-action-receive-money',
    icon: 'cashIn',
    iconTone: 'success',
    badgeClassName: 'bg-success-bg',
  },
  {
    type: 'attendance',
    label: 'Attendance',
    accessibilityLabel: 'Quick action: Attendance',
    testID: 'quick-action-attendance',
    icon: 'attendance',
    iconTone: 'brand',
    badgeClassName: 'bg-brand-bg',
  },
] as const;

interface QuickActionsSectionProps {
  onSelectAction: (action: HomeQuickActionType) => void;
  disabled?: boolean;
}

export function QuickActionsSection({
  onSelectAction,
  disabled = false,
}: QuickActionsSectionProps) {
  return (
    <View className="px-screen-x mt-section-gap" testID="home-quick-actions">
      <SectionHeader title="Quick Actions" className="mb-sm" />

      <View className="flex-row gap-sm">
        {QUICK_ACTIONS.map((action) => (
          <Pressable
            key={action.type}
            accessibilityRole={Platform.OS === 'web' ? undefined : 'button'}
            accessibilityLabel={action.accessibilityLabel}
            testID={action.testID}
            disabled={disabled}
            onPress={() => onSelectAction(action.type)}
            className={cn(
              'flex-1 min-w-0 min-h-touch-min bg-surface border border-border rounded-card px-xs py-smd items-center justify-center gap-xs shadow-sm active:bg-surface-muted active:opacity-90 active:scale-[0.985]',
              disabled && 'opacity-disabled',
            )}
          >
            <View
              className={cn(
                'w-9 h-9 rounded-full items-center justify-center',
                action.badgeClassName,
              )}
            >
              <AppIcon name={action.icon} size={IconSizes.md} tone={action.iconTone} />
            </View>
            <Text
              className="text-caption font-semibold text-foreground text-center"
              numberOfLines={2}
              ellipsizeMode="tail"
            >
              {action.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
