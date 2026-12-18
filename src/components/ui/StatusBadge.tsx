import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { Badge } from '@/components/primitives/badge';
import { Text } from '@/components/primitives/text';
import { cn } from '@/lib/utils';

export type BadgeStatus = 'success' | 'warning' | 'error' | 'info' | 'accent' | 'neutral';

interface StatusBadgeProps {
  status: string;
  type?: BadgeStatus;
  showDot?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  className?: string;
}

const TONE_CLASSES: Record<BadgeStatus, { container: string; dot: string; text: string }> = {
  success: {
    container: 'bg-success-bg border-success-bg',
    dot: 'bg-success',
    text: 'text-success',
  },
  warning: {
    container: 'bg-warning-bg border-warning-bg',
    dot: 'bg-warning',
    text: 'text-warning',
  },
  error: {
    container: 'bg-error-bg border-error-bg',
    dot: 'bg-error',
    text: 'text-error',
  },
  info: {
    container: 'bg-brand-bg border-brand-bg',
    dot: 'bg-brand',
    text: 'text-brand',
  },
  accent: {
    container: 'bg-accent-bg border-accent-bg',
    dot: 'bg-accent',
    text: 'text-accent-ink',
  },
  neutral: {
    container: 'bg-neutral-bg border-neutral-bg',
    dot: 'bg-neutral',
    text: 'text-neutral-ink',
  },
};

function resolveSemanticType(status: string, fallback: BadgeStatus): BadgeStatus {
  const statusLower = status.toLowerCase();

  if (
    statusLower === 'in progress' ||
    statusLower === 'on track' ||
    statusLower === 'finishing' ||
    statusLower === 'delayed'
  ) {
    return 'info';
  }

  if (statusLower === 'completed') {
    return 'accent';
  }

  if (statusLower === 'on hold') {
    return 'neutral';
  }

  if (
    statusLower === 'available' ||
    statusLower.includes('success') ||
    statusLower.includes('active') ||
    statusLower.includes('present') ||
    statusLower.includes('paid')
  ) {
    return 'success';
  }

  if (
    statusLower.includes('warning') ||
    statusLower.includes('pending') ||
    statusLower.includes('half day') ||
    statusLower.includes('low stock')
  ) {
    return 'warning';
  }

  if (
    statusLower === 'out of stock' ||
    statusLower.includes('error') ||
    statusLower.includes('failed') ||
    statusLower.includes('absent')
  ) {
    return 'error';
  }

  return fallback;
}

export function StatusBadge({
  status,
  type = 'info',
  showDot = true,
  compact = false,
  style,
  className,
}: StatusBadgeProps) {
  const semanticType = resolveSemanticType(status, type);
  const tone = TONE_CLASSES[semanticType];

  return (
    <Badge
      style={style}
      className={cn(
        'self-start gap-1.5 px-2.5 py-xs',
        compact && 'gap-xs px-2 py-0.5',
        tone.container,
        className
      )}
    >
      {showDot ? <View className={cn('h-1.5 w-1.5 rounded-full', tone.dot)} /> : null}
      <Text
        className={cn(
          'text-label font-bold tracking-wide capitalize',
          tone.text
        )}
      >
        {status}
      </Text>
    </Badge>
  );
}
