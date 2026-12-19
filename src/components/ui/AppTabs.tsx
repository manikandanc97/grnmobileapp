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
import Animated, {
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { Spacing, TabTokens, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface AppTabItem<T extends string = string> {
  key: T;
  label: string;
  badge?: number | string;
  accessibilityLabel?: string;
  disabled?: boolean;
  icon?: (active: boolean) => React.ReactNode;
}

export interface AppTabsProps<T extends string = string> {
  tabs: readonly AppTabItem<T>[];
  activeKey: T;
  onSelect: (key: T) => void;
  variant?: 'equal' | 'scrollable' | 'adaptive';
  scrollProgress?: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

function AppTabsImpl<T extends string = string>({
  tabs,
  activeKey,
  onSelect,
  variant = 'equal',
  scrollProgress,
  style,
  contentContainerStyle,
  testID,
}: AppTabsProps<T>) {
  const theme = useTheme();
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const tabLayoutsRef = useRef<Record<string, { x: number; width: number }>>({});
  const containerWidthRef = useRef<number>(0);
  const equalTabXs = useSharedValue<number[]>([]);
  const equalTabWidths = useSharedValue<number[]>([]);
  const tabCountShared = useSharedValue(tabs.length);

  useEffect(() => {
    tabCountShared.value = tabs.length;
  }, [tabs.length, tabCountShared]);

  const isScrollable = variant === 'scrollable' || variant === 'adaptive';
  const hasSlidingIndicator = !isScrollable && Boolean(scrollProgress);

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

  const handleTabLayout = useCallback(
    (key: string, index: number, e: LayoutChangeEvent) => {
      const { x, width } = e.nativeEvent.layout;
      const prev = tabLayoutsRef.current[key];
      const changed = !prev || Math.abs(prev.x - x) > 0.5 || Math.abs(prev.width - width) > 0.5;
      tabLayoutsRef.current[key] = { x, width };

      if (hasSlidingIndicator && changed) {
        const nextXs = tabs.map((t, i) =>
          i === index ? x : (tabLayoutsRef.current[t.key]?.x ?? 0),
        );
        const nextWidths = tabs.map((t, i) =>
          i === index ? width : (tabLayoutsRef.current[t.key]?.width ?? 0),
        );
        // eslint-disable-next-line react-hooks/immutability
        equalTabXs.value = nextXs;
        // eslint-disable-next-line react-hooks/immutability
        equalTabWidths.value = nextWidths;
      }

      if (isScrollable && key === activeKey) {
        scrollToActiveTab();
      }
    },
    [hasSlidingIndicator, tabs, equalTabXs, equalTabWidths, isScrollable, activeKey, scrollToActiveTab],
  );

  const indicatorAnimatedStyle = useAnimatedStyle(() => {
    if (!scrollProgress) {
      return { opacity: 0 };
    }
    const count = tabCountShared.value;
    const xs = equalTabXs.value;
    const widths = equalTabWidths.value;
    if (xs.length !== count || widths.length !== count || count === 0) {
      return { opacity: 0 };
    }
    const firstWidth = widths[0] ?? 0;
    if (firstWidth <= 0) {
      return { opacity: 0 };
    }
    const progress = Math.max(0, Math.min(count - 1, scrollProgress.value));
    const lower = Math.floor(progress);
    const upper = Math.min(count - 1, lower + 1);
    const frac = progress - lower;
    const x = xs[lower] + (xs[upper] - xs[lower]) * frac;
    const width = widths[lower] + (widths[upper] - widths[lower]) * frac;

    return {
      opacity: 1,
      transform: [{ translateX: x }],
      width,
    };
  });

  const renderTab = (tab: AppTabItem<T>, index: number) => {
    const isActive = tab.key === activeKey;
    const isDisabled = Boolean(tab.disabled);

    return (
      <Pressable
        key={tab.key}
        accessibilityRole="tab"
        accessibilityLabel={tab.accessibilityLabel ?? tab.label}
        accessibilityState={{ selected: isActive, disabled: isDisabled }}
        disabled={isDisabled}
        onLayout={
          isScrollable || hasSlidingIndicator
            ? (e) => handleTabLayout(tab.key, index, e)
            : undefined
        }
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
          isActive && !hasSlidingIndicator && { borderBottomColor: theme.brand },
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
        {tab.badge !== undefined && tab.badge !== 0 && tab.badge !== '' ? (
          <View
            style={[
              styles.badge,
              {
                backgroundColor: isActive ? theme.brand : theme.surfaceMuted,
                borderColor: isActive ? theme.brand : theme.border,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.badgeText,
                { color: isActive ? theme.onPrimary : theme.textSecondary },
              ]}
            >
              {tab.badge}
            </Text>
          </View>
        ) : null}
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
          {tabs.map((tab, index) => renderTab(tab, index))}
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
      {tabs.map((tab, index) => renderTab(tab, index))}
      {hasSlidingIndicator ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.slidingIndicator,
            { backgroundColor: theme.brand },
            indicatorAnimatedStyle,
          ]}
        />
      ) : null}
    </View>
  );
}

export const AppTabs = React.memo(AppTabsImpl) as typeof AppTabsImpl;

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: TabTokens.borderBottomWidth,
    position: 'relative',
  },
  slidingIndicator: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    height: TabTokens.indicatorHeight,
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
  badge: {
    minWidth: 20,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 13,
  },
  pressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.45,
  },
});
