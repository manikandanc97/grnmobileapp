import React from 'react';
import { Pressable, StyleProp, View, ViewStyle } from 'react-native';
import { Text } from '@/components/primitives/text';
import { cn } from '@/lib/utils';

export interface SectionHeaderProps {
  title: string;
  actionLabel?: string;
  actionAccessibilityLabel?: string;
  onActionPress?: () => void;
  rightElement?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  className?: string;
  titleClassName?: string;
}

export function SectionHeader({
  title,
  actionLabel,
  actionAccessibilityLabel,
  onActionPress,
  rightElement,
  style,
  className,
  titleClassName,
}: SectionHeaderProps) {
  return (
    <View
      style={style}
      className={cn('flex-row items-center justify-between gap-sm mb-md', className)}
    >
      <Text variant="h4" className={cn('flex-1', titleClassName)}>
        {title}
      </Text>
      {rightElement}
      {actionLabel && onActionPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionAccessibilityLabel ?? actionLabel}
          onPress={onActionPress}
          className="py-xs px-sm rounded-sm min-h-touch-min justify-center active:bg-surface-muted"
        >
          <Text className="text-caption font-bold text-brand">{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
