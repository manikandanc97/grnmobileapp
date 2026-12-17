import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Spacing } from '@/constants/theme';
import { cn } from '@/lib/utils';

export interface BottomActionBarProps {
  children: React.ReactNode;
  aboveTabBar?: boolean;
  style?: StyleProp<ViewStyle>;
  className?: string;
}

export function BottomActionBar({
  children,
  aboveTabBar = false,
  style,
  className,
}: BottomActionBarProps) {
  const insets = useSafeAreaInsets();

  return (
    <View
      className={cn(
        'flex-row px-screen-x pt-smd bg-surface border-t border-border gap-smd',
        className
      )}
      style={[
        { paddingBottom: aboveTabBar ? Spacing.smd : Math.max(insets.bottom, Spacing.md) },
        style,
      ]}
    >
      {children}
    </View>
  );
}
