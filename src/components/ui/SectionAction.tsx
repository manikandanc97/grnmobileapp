import React from 'react';
import { Pressable, StyleProp, ViewStyle } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';

export interface SectionActionProps {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
  showChevron?: boolean;
  style?: StyleProp<ViewStyle>;
  className?: string;
}

/**
 * Reusable section header action link (e.g., "View All >") with a >=48dp touch target.
 */
export function SectionAction({
  label,
  onPress,
  accessibilityLabel,
  showChevron = true,
  style,
  className,
}: SectionActionProps) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={style}
      className={cn(
        'flex-row items-center gap-0.5 py-xs px-sm rounded-sm min-h-touch-min justify-center active:bg-surface-muted active:opacity-pressed',
        className
      )}
    >
      <Text className="text-caption font-bold text-brand">{label}</Text>
      {showChevron ? <ChevronRight size={14} color={theme.brand} /> : null}
    </Pressable>
  );
}
