import React from 'react';
import { View, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Spacing, Colors, LayoutTokens } from '@/constants/theme';

export interface BottomActionBarProps {
  children: React.ReactNode;
  aboveTabBar?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function BottomActionBar({ children, aboveTabBar = false, style }: BottomActionBarProps) {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.container,
        { paddingBottom: aboveTabBar ? Spacing.smd : Math.max(insets.bottom, Spacing.md) },
        style
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.smd,
    backgroundColor: Colors.light.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    gap: Spacing.smd,
  },
});
