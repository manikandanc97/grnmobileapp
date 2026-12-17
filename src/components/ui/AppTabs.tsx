import React, { ComponentRef, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  StyleProp,
  ViewStyle,
  LayoutChangeEvent,
} from 'react-native';
import { Spacing, TabTokens, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface AppTabItem<T extends string = string> {
  key: T;
  label: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  icon?: (active: boolean) => React.ReactNode;
}

export interface AppTabsProps<T extends string = string> {
  tabs: readonly AppTabItem<T>[];
  activeKey: T;
  onSelect: (key: T) => void;
  variant?: 'equal' | 'scrollable' | 'adaptive';
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

export function AppTabs<T extends string = string>({
  tabs,
  activeKey,
  onSelect,
  variant = 'equal',
  style,
  contentContainerStyle,
  testID,
}: AppTabsProps<T>) {
  const theme = useTheme();
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const tabLayoutsRef = useRef<Record<string, { x: number; width: number }>>({});
  const containerWidthRef = useRef<number>(0);

  const isScrollable = variant === 'scrollable' || variant === 'adaptive';

  const scrollToActiveTab = useCallback(() => {
    if (!isScrollable || !scrollRef.current) return;
    const layout = tabLayoutsRef.current[activeKey];
    const containerWidth = containerWidthRef.current;
    if (!layout || containerWidth <= 0) return;

    const targetX = Math.max(0, layout.x - (containerWidth - layout.width) / 2);
    scrollRef.current.scrollTo({ x: targetX, animated: true });
  }, [activeKey, isScrollable]);

  useEffect(() => {
    scrollToActiveTab();
  }, [scrollToActiveTab]);

  const handleTabLayout = (key: string) => (e: LayoutChangeEvent) => {
    tabLayoutsRef.current[key] = {
      x: e.nativeEvent.layout.x,
      width: e.nativeEvent.layout.width,
    };
    if (key === activeKey) {
      scrollToActiveTab();
    }
  };

  const renderTab = (tab: AppTabItem<T>) => {
    const isActive = tab.key === activeKey;
    const isDisabled = Boolean(tab.disabled);

    return (
      <Pressable
        key={tab.key}
        accessibilityRole="tab"
        accessibilityLabel={tab.accessibilityLabel ?? tab.label}
        accessibilityState={{ selected: isActive, disabled: isDisabled }}
        disabled={isDisabled}
        onLayout={isScrollable ? handleTabLayout(tab.key) : undefined}
        onPress={() => {
          if (!isDisabled) {
            onSelect(tab.key);
          }
        }}
        style={({ pressed }) => [
          styles.tabItem,
          variant === 'equal'
            ? styles.tabItemEqual
            : variant === 'adaptive'
              ? styles.tabItemAdaptive
              : styles.tabItemScrollable,
          isActive && { borderBottomColor: theme.brand },
          pressed && !isDisabled && styles.pressed,
          isDisabled && styles.disabled,
        ]}
      >
        {tab.icon ? <View style={styles.iconWrap}>{tab.icon(isActive)}</View> : null}
        <Text
          numberOfLines={1}
          style={[
            styles.tabText,
            isScrollable && styles.tabTextNoShrink,
            { color: theme.textSecondary },
            isActive && [styles.tabTextActive, { color: theme.brand }],
          ]}
        >
          {tab.label}
        </Text>
      </Pressable>
    );
  };

  if (isScrollable) {
    return (
      <View
        accessibilityRole="tablist"
        testID={testID}
        onLayout={(e) => {
          containerWidthRef.current = e.nativeEvent.layout.width;
          scrollToActiveTab();
        }}
        style={[
          styles.container,
          {
            backgroundColor: theme.surface,
            borderBottomColor: theme.border,
          },
          style,
        ]}
      >
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            variant === 'adaptive' && styles.adaptiveScrollContent,
            contentContainerStyle,
          ]}
        >
          {tabs.map(renderTab)}
        </ScrollView>
      </View>
    );
  }

  return (
    <View
      accessibilityRole="tablist"
      testID={testID}
      style={[
        styles.container,
        styles.equalRow,
        {
          backgroundColor: theme.surface,
          borderBottomColor: theme.border,
        },
        style,
      ]}
    >
      {tabs.map(renderTab)}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: TabTokens.borderBottomWidth,
  },
  equalRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    gap: Spacing.xs,
  },
  adaptiveScrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
  },
  tabItem: {
    minHeight: TabTokens.minHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: TabTokens.paddingVertical,
    paddingHorizontal: TabTokens.paddingHorizontal,
    borderBottomWidth: TabTokens.indicatorHeight,
    borderBottomColor: 'transparent',
    gap: TabTokens.iconGap,
  },
  tabItemEqual: {
    flex: 1,
    minWidth: 0,
  },
  tabItemAdaptive: {
    flexGrow: 1,
    flexShrink: 0,
  },
  tabItemScrollable: {
    flexShrink: 0,
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: {
    ...Typography.tab,
    textAlign: 'center',
    flexShrink: 1,
  },
  tabTextNoShrink: {
    flexShrink: 0,
  },
  tabTextActive: {
    ...Typography.tabActive,
  },
  pressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.45,
  },
});
