import React, { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  DimensionValue,
  Easing,
  Platform,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { UiStyles } from '@/constants/uiStyles';

// Module-level synchronized pulse driver so all visible skeleton primitives
// animate in unison and stop cleanly when the last skeleton unmounts.
let sharedPulseValue: Animated.Value | null = null;
let sharedPulseLoop: Animated.CompositeAnimation | null = null;
let subscriberCount = 0;
let reduceMotionEnabled = false;
let reduceMotionChecked = false;

function getPulseValue(): Animated.Value {
  if (!sharedPulseValue) {
    sharedPulseValue = new Animated.Value(0);
  }
  return sharedPulseValue;
}

function startSharedPulse() {
  if (reduceMotionEnabled || sharedPulseLoop) return;
  const val = getPulseValue();
  val.setValue(0);
  const useNativeDriver = Platform.OS !== 'web';
  sharedPulseLoop = Animated.loop(
    Animated.sequence([
      Animated.timing(val, {
        toValue: 1,
        duration: 850,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver,
      }),
      Animated.timing(val, {
        toValue: 0,
        duration: 850,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver,
      }),
    ]),
  );
  sharedPulseLoop.start();
}

function stopSharedPulse() {
  if (sharedPulseLoop) {
    sharedPulseLoop.stop();
    sharedPulseLoop = null;
  }
}

export function useSkeletonOpacity(): Animated.AnimatedInterpolation<number> | number {
  const [isReduced, setIsReduced] = useState(reduceMotionEnabled);

  useEffect(() => {
    let mounted = true;
    subscriberCount += 1;

    if (!reduceMotionChecked) {
      reduceMotionChecked = true;
      AccessibilityInfo.isReduceMotionEnabled()
        .then((enabled) => {
          reduceMotionEnabled = Boolean(enabled);
          if (mounted) setIsReduced(reduceMotionEnabled);
          if (reduceMotionEnabled) {
            stopSharedPulse();
          } else if (subscriberCount > 0) {
            startSharedPulse();
          }
        })
        .catch(() => {});
    } else if (!reduceMotionEnabled) {
      startSharedPulse();
    }

    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      reduceMotionEnabled = Boolean(enabled);
      if (mounted) setIsReduced(reduceMotionEnabled);
      if (reduceMotionEnabled) {
        stopSharedPulse();
      } else if (subscriberCount > 0) {
        startSharedPulse();
      }
    });

    return () => {
      mounted = false;
      subscriberCount = Math.max(0, subscriberCount - 1);
      if (subscriberCount === 0) {
        stopSharedPulse();
      }
      sub?.remove?.();
    };
  }, []);

  if (isReduced) {
    return 0.55;
  }

  return getPulseValue().interpolate({
    inputRange: [0, 1],
    outputRange: [0.4, 0.78],
  });
}

export interface SkeletonBlockProps {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  tone?: 'default' | 'muted' | 'strong';
  style?: StyleProp<ViewStyle>;
}

export function SkeletonBlock({
  width = '100%',
  height = 16,
  borderRadius = Radius.sm,
  tone = 'default',
  style,
}: SkeletonBlockProps) {
  const opacity = useSkeletonOpacity();
  const backgroundColor =
    tone === 'muted'
      ? Colors.light.surfaceMuted
      : tone === 'strong'
        ? Colors.light.borderStrong
        : Colors.light.border;

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.block,
        {
          width,
          height,
          borderRadius,
          backgroundColor,
          opacity,
        },
        style,
      ]}
    />
  );
}

export interface SkeletonTextProps {
  width?: DimensionValue;
  height?: number;
  lines?: number;
  lastLineWidth?: DimensionValue;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}

export function SkeletonText({
  width = '100%',
  height = 14,
  lines = 1,
  lastLineWidth = '68%',
  gap = Spacing.xs + 2,
  style,
}: SkeletonTextProps) {
  if (lines <= 1) {
    return (
      <SkeletonBlock
        width={width}
        height={height}
        borderRadius={Radius.xs}
        style={style}
      />
    );
  }

  return (
    <View style={[{ gap }, style]}>
      {Array.from({ length: lines }).map((_, idx) => {
        const isLast = idx === lines - 1;
        return (
          <SkeletonBlock
            key={idx}
            width={isLast ? lastLineWidth : width}
            height={height}
            borderRadius={Radius.xs}
          />
        );
      })}
    </View>
  );
}

export interface SkeletonCircleProps {
  size?: number;
  tone?: 'default' | 'muted' | 'strong';
  style?: StyleProp<ViewStyle>;
}

export function SkeletonCircle({ size = 44, tone = 'default', style }: SkeletonCircleProps) {
  return (
    <SkeletonBlock
      width={size}
      height={size}
      borderRadius={Radius.full}
      tone={tone}
      style={style}
    />
  );
}

export interface SkeletonImageProps {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

export function SkeletonImage({
  width = '100%',
  height = 160,
  borderRadius = Radius.md,
  style,
}: SkeletonImageProps) {
  return (
    <SkeletonBlock
      width={width}
      height={height}
      borderRadius={borderRadius}
      tone="muted"
      style={style}
    />
  );
}

export interface SkeletonCardProps {
  children?: React.ReactNode;
  padding?: number;
  borderRadius?: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}

export function SkeletonCard({
  children,
  padding = Spacing.md,
  borderRadius = Radius.lg,
  gap = Spacing.sm,
  style,
}: SkeletonCardProps) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.card,
        {
          padding,
          borderRadius,
          gap,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export interface SkeletonListItemProps {
  hasAvatar?: boolean;
  avatarSize?: number;
  avatarRadius?: number;
  lines?: number;
  hasTrailing?: boolean;
  trailingWidth?: number;
  trailingHeight?: number;
  style?: StyleProp<ViewStyle>;
}

export function SkeletonListItem({
  hasAvatar = true,
  avatarSize = 44,
  avatarRadius = Radius.md,
  lines = 2,
  hasTrailing = true,
  trailingWidth = 64,
  trailingHeight = 16,
  style,
}: SkeletonListItemProps) {
  return (
    <SkeletonCard style={style}>
      <View style={styles.listItemRow}>
        {hasAvatar ? (
          <SkeletonBlock
            width={avatarSize}
            height={avatarSize}
            borderRadius={avatarRadius}
            tone="muted"
          />
        ) : null}
        <View style={styles.listItemBody}>
          <SkeletonText width="72%" height={15} />
          {lines > 1 ? <SkeletonText width="48%" height={12} /> : null}
        </View>
        {hasTrailing ? (
          <SkeletonBlock width={trailingWidth} height={trailingHeight} borderRadius={Radius.xs} />
        ) : null}
      </View>
    </SkeletonCard>
  );
}

export interface LoadingSkeletonProps {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  type?: 'text' | 'card' | 'avatar';
}

export function LoadingSkeleton({
  width,
  height,
  borderRadius,
  style,
  type,
}: LoadingSkeletonProps) {
  if (type === 'avatar') {
    const size = typeof height === 'number' ? height : typeof width === 'number' ? width : 48;
    return <SkeletonCircle size={size} style={style} />;
  }
  if (type === 'text') {
    return (
      <SkeletonText
        width={width ?? '100%'}
        height={typeof height === 'number' ? height : 16}
        style={[{ marginBottom: Spacing.xs }, style]}
      />
    );
  }
  if (type === 'card') {
    return (
      <SkeletonBlock
        width={width ?? '100%'}
        height={height ?? 120}
        borderRadius={borderRadius ?? Radius.lg}
        style={[{ marginBottom: Spacing.md }, style]}
      />
    );
  }
  return (
    <SkeletonBlock
      width={width ?? '100%'}
      height={height ?? 20}
      borderRadius={borderRadius ?? Radius.sm}
      style={style}
    />
  );
}

const styles = StyleSheet.create({
  block: {
    overflow: 'hidden',
  },
  card: {
    ...UiStyles.card,
  },
  listItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 4,
  },
  listItemBody: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
});
