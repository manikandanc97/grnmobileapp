import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { AppIcon, type IconTone } from '@/components/ui/AppIcon';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/primitives/text';
import type { AppIconName } from '@/constants/icons';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';

export type HomeQuickActionType = 'add-site' | 'expense' | 'receipt' | 'attendance';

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
    type: 'add-site',
    label: 'Add Site',
    accessibilityLabel: 'Quick action: Add Site',
    testID: 'quick-action-add-site',
    icon: 'site',
    iconTone: 'accentInk',
    badgeClassName: 'bg-accent-bg',
  },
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

      <View className="flex-row items-stretch bg-surface border border-border rounded-card overflow-hidden shadow-sm">
        {QUICK_ACTIONS.map((action, index) => (
          <React.Fragment key={action.type}>
            {index > 0 ? (
              <View className="w-px bg-border my-smd" />
            ) : null}
            <Pressable
              accessibilityRole={Platform.OS === 'web' ? undefined : 'button'}
              accessibilityLabel={action.accessibilityLabel}
              testID={action.testID}
              disabled={disabled}
              onPress={() => onSelectAction(action.type)}
              className={cn(
                'flex-1 min-w-0 min-h-touch-min px-1.5 py-smd items-center justify-center gap-xs active:bg-surface-muted active:opacity-90',
                disabled && 'opacity-disabled',
              )}
            >
              <View
                className={cn(
                  'w-10 h-10 rounded-full items-center justify-center',
                  action.badgeClassName,
                )}
              >
                <AppIcon name={action.icon} size={IconSizes.md} tone={action.iconTone} />
              </View>
              <Text
                className="text-caption font-semibold text-foreground text-center leading-tight"
                numberOfLines={2}
                ellipsizeMode="tail"
                adjustsFontSizeToFit
                minimumFontScale={0.85}
              >
                {action.label}
              </Text>
            </Pressable>
          </React.Fragment>
        ))}
      </View>
    </View>
  );
}
