import React from 'react';
import { GestureResponderHandlers, Pressable, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';

interface BottomSheetHeaderProps {
  title: string;
  titleIcon?: React.ReactNode;
  subtitle?: string;
  showHeader: boolean;
  titleNumberOfLines: number;
  dismissible: boolean;
  onBack?: () => void;
  backAccessibilityLabel: string;
  closeAccessibilityLabel: string;
  onClosePress: () => void;
  panHandlers: GestureResponderHandlers;
}

export function BottomSheetHeader({
  title,
  titleIcon,
  subtitle,
  showHeader,
  titleNumberOfLines,
  dismissible,
  onBack,
  backAccessibilityLabel,
  closeAccessibilityLabel,
  onClosePress,
  panHandlers,
}: BottomSheetHeaderProps) {
  return (
    <View collapsable={false} className="shrink-0" {...panHandlers}>
      <View className="py-xs mb-xs items-center">
        <View className="w-11 h-1 rounded-full bg-border-strong" />
      </View>
      {showHeader ? (
        <View className="flex-row items-start justify-between pb-smd border-b border-border-subtle mb-sm gap-xs">
          {onBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={backAccessibilityLabel}
              disabled={!dismissible}
              onPress={onBack}
              className={cn(
                'w-touch-min h-touch-min items-center justify-center -ml-sm active:opacity-pressed',
                !dismissible && 'opacity-disabled',
              )}
            >
              <AppIcon name="back" size={IconSizes.md} tone="brand" />
            </Pressable>
          ) : null}
          <View className="flex-1 min-w-0 pt-0.5">
            <View className="flex-row items-center gap-xs">
              {titleIcon ? <View className="shrink-0">{titleIcon}</View> : null}
              <Text
                variant="h4"
                className="text-heading flex-1 min-w-0"
                accessibilityRole="header"
                numberOfLines={titleNumberOfLines > 0 ? titleNumberOfLines : undefined}
              >
                {title}
              </Text>
            </View>
            {subtitle ? (
              <Text
                variant="muted"
                className="text-foreground-secondary mt-0.5"
                numberOfLines={2}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={closeAccessibilityLabel}
            disabled={!dismissible}
            onPress={onClosePress}
            className={cn(
              'w-touch-min h-touch-min items-center justify-center -mr-sm active:opacity-pressed',
              !dismissible && 'opacity-disabled',
            )}
          >
            <View className="w-touch-compact h-touch-compact rounded-full bg-surface-muted border border-border-subtle items-center justify-center">
              <AppIcon name="close" size={IconSizes.sm} tone="secondary" />
            </View>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
