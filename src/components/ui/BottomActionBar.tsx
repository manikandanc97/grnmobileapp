import React, { useEffect, useState } from 'react';
import { Keyboard, Platform, StyleProp, View, ViewStyle } from 'react-native';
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
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setKeyboardVisible(true),
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardVisible(false),
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const bottomPadding = keyboardVisible
    ? Spacing.smd
    : aboveTabBar
      ? Spacing.smd
      : Math.max(insets.bottom, Spacing.md);

  return (
    <View
      className={cn(
        'flex-row px-screen-x pt-smd bg-surface border-t border-border gap-smd',
        className
      )}
      style={[
        { paddingBottom: bottomPadding },
        style,
      ]}
    >
      {children}
    </View>
  );
}
