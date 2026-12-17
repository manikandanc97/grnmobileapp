import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { Text } from '@/components/primitives/text';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  style,
  className,
}: EmptyStateProps) {
  return (
    <View
      style={style}
      className={cn('py-2xl px-xl items-center justify-center', className)}
    >
      {icon ? (
        <View className="mb-md items-center justify-center">{icon}</View>
      ) : null}
      <Text className="text-body font-semibold text-foreground mb-xs text-center">
        {title}
      </Text>
      {description ? (
        <Text variant="muted" className="text-foreground-secondary text-center">
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <View className="mt-lg w-full max-w-50">
          <Button title={actionLabel} onPress={onAction} variant="secondary" />
        </View>
      ) : null}
    </View>
  );
}
