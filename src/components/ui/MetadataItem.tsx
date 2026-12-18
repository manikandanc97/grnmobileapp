import React from 'react';
import { View } from 'react-native';
import { AppIcon, type IconSizeToken, type IconTone } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import type { AppIconName } from '@/constants/icons';
import { IconStrokeWidths } from '@/constants/theme';
import { cn } from '@/lib/utils';

export interface MetadataItemProps {
  icon: AppIconName;
  text: string;
  iconSize?: IconSizeToken;
  tone?: IconTone;
  strokeWidth?: number;
  numberOfLines?: number;
  className?: string;
  textClassName?: string;
}

/**
 * Standardized secondary metadata row with a leading icon and truncated text.
 * Uses centralized caption typography, regular weight, and muted semantic tokens.
 */
export function MetadataItem({
  icon,
  text,
  iconSize = 'xs',
  tone = 'muted',
  strokeWidth = IconStrokeWidths.regular,
  numberOfLines = 1,
  className,
  textClassName,
}: MetadataItemProps) {
  return (
    <View className={cn('flex-row items-center gap-xs min-w-0 shrink', className)}>
      <View className="shrink-0">
        <AppIcon name={icon} size={iconSize} tone={tone} strokeWidth={strokeWidth} />
      </View>
      <Text
        className={cn('text-caption font-normal text-muted shrink', textClassName)}
        numberOfLines={numberOfLines}
        ellipsizeMode="tail"
      >
        {text}
      </Text>
    </View>
  );
}
