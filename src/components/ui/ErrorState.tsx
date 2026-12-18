import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { Button } from '@/components/ui/Button';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  style?: StyleProp<ViewStyle>;
  className?: string;
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  retryLabel = 'Retry',
  style,
  className,
}: ErrorStateProps) {
  return (
    <Card
      style={style}
      className={cn('bg-error-bg border-error p-xl gap-0', className)}
    >
      <View className="flex-row items-center gap-sm mb-xs">
        <AppIcon name="error" size={IconSizes.md} tone="error" />
        <Text className="flex-1 text-body font-bold text-error">{title}</Text>
      </View>
      <Text variant="muted" className="text-error mb-md">
        {message}
      </Text>
      {onRetry ? (
        <View className="mt-sm">
          <Button
            title={retryLabel}
            onPress={onRetry}
            variant="secondary"
            icon={<AppIcon name="refresh" size={IconSizes.sm} tone="default" />}
          />
        </View>
      ) : null}
    </Card>
  );
}
