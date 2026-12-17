import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { Text } from '@/components/primitives/text';
import { SectionAction } from '@/components/ui/SectionAction';
import { cn } from '@/lib/utils';

export interface SectionHeaderProps {
  title: string;
  actionLabel?: string;
  actionAccessibilityLabel?: string;
  onActionPress?: () => void;
  showActionChevron?: boolean;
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
  showActionChevron = true,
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
        <SectionAction
          label={actionLabel}
          accessibilityLabel={actionAccessibilityLabel ?? actionLabel}
          onPress={onActionPress}
          showChevron={showActionChevron}
        />
      ) : null}
    </View>
  );
}
