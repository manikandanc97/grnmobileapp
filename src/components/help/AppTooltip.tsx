import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AccessibilityInfo,
  Keyboard,
  LayoutChangeEvent,
  Modal,
  Platform,
  Pressable,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TooltipTokens } from '@/constants/theme';
import { MotionDurations, MotionEasings, MotionScales } from '@/constants/motion';
import type { HelpCalculationData, HelpContentEntry } from '@/types/help';
import {
  AnchorRect,
  ComputedTooltipLayout,
  computeTooltipPosition,
  TOOLTIP_ARROW_WIDTH,
  TOOLTIP_EDGE_MARGIN,
  TOOLTIP_MAX_WIDTH,
  TooltipPlacement,
} from '@/components/help/tooltipPositioning';
import { TooltipPointer } from '@/components/help/TooltipPointer';
import { TooltipCardContent } from '@/components/help/TooltipCardContent';

export { computeTooltipPosition };
export type { AnchorRect, ComputedTooltipLayout, TooltipPlacement };

export interface AppTooltipProps {
  visible: boolean;
  anchor: AnchorRect | null;
  entry: HelpContentEntry;
  calculation?: HelpCalculationData | null;
  onClose: () => void;
  onOpenFullGuide?: () => void;
  hasFullSheet?: boolean;
}

export function AppTooltip({
  visible,
  anchor,
  entry,
  calculation,
  onClose,
  onOpenFullGuide,
  hasFullSheet = true,
}: AppTooltipProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();

  const [measuredHeight, setMeasuredHeight] = useState(140);
  const [headerHeight, setHeaderHeight] = useState(44);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const opacity = useSharedValue(0);
  const scale = useSharedValue<number>(MotionScales.tooltipInitial);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => setKeyboardHeight(e.endCoordinates?.height ?? 0),
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardHeight(0),
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (visible && anchor) {
      if (reducedMotion) {
        opacity.value = 1;
        scale.value = 1;
      } else {
        opacity.value = 0;
        scale.value = MotionScales.tooltipInitial;
        opacity.value = withTiming(1, { duration: MotionDurations.tooltip, easing: MotionEasings.standard });
        scale.value = withTiming(1, { duration: MotionDurations.tooltip, easing: MotionEasings.standard });
      }
      if (Platform.OS !== 'web') {
        AccessibilityInfo.announceForAccessibility(`${entry.title}. ${entry.tooltipSummary}`);
      }
    } else {
      opacity.value = 0;
      scale.value = MotionScales.tooltipInitial;
    }
  }, [visible, anchor, entry.title, entry.tooltipSummary, reducedMotion, opacity, scale]);

  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [visible, onClose]);

  const tooltipWidth = useMemo(() => {
    const available = windowWidth - insets.left - insets.right - TOOLTIP_EDGE_MARGIN * 2;
    return Math.max(220, Math.min(TOOLTIP_MAX_WIDTH, available));
  }, [windowWidth, insets.left, insets.right]);

  const layout = useMemo(() => {
    if (!anchor) return null;
    return computeTooltipPosition({
      anchor,
      tooltipWidth,
      tooltipHeight: measuredHeight,
      windowWidth,
      windowHeight,
      safeTop: insets.top,
      safeBottom: insets.bottom,
      safeLeft: insets.left,
      safeRight: insets.right,
      keyboardHeight,
    });
  }, [
    anchor,
    tooltipWidth,
    measuredHeight,
    windowWidth,
    windowHeight,
    insets.top,
    insets.bottom,
    insets.left,
    insets.right,
    keyboardHeight,
  ]);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const nextHeight = Math.round(event.nativeEvent.layout.height);
    if (nextHeight > 0) {
      setMeasuredHeight((prev) => (Math.abs(prev - nextHeight) > 1 ? nextHeight : prev));
    }
  }, []);

  const handleHeaderLayout = useCallback((event: LayoutChangeEvent) => {
    const nextHeight = Math.round(event.nativeEvent.layout.height);
    if (nextHeight > 0) {
      setHeaderHeight((prev) => (Math.abs(prev - nextHeight) > 1 ? nextHeight : prev));
    }
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  if (!visible || !anchor || !layout) return null;

  const activeCalc = calculation ?? entry.staticCalculation ?? null;
  const arrowFillColor =
    layout.placement === 'bottom'
      ? TooltipTokens.headerBg
      : layout.placement === 'left' || layout.placement === 'right'
        ? layout.arrowTop + TOOLTIP_ARROW_WIDTH / 2 < headerHeight
          ? TooltipTokens.headerBg
          : TooltipTokens.bodyBg
        : TooltipTokens.bodyBg;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View className="flex-1" pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss help tooltip"
          onPress={onClose}
          className="absolute inset-0"
        />

        <Animated.View
          onLayout={handleLayout}
          accessibilityViewIsModal
          style={[
            {
              position: 'absolute',
              left: layout.left,
              top: layout.top,
              width: layout.width,
              shadowColor: TooltipTokens.shadowColor,
              shadowOffset: TooltipTokens.shadowOffset,
              shadowOpacity: TooltipTokens.shadowOpacity,
              shadowRadius: TooltipTokens.shadowRadius,
            },
            animatedStyle,
          ]}
        >
          <TooltipCardContent
            entry={entry}
            activeCalc={activeCalc}
            onHeaderLayout={handleHeaderLayout}
            onClose={onClose}
            onOpenFullGuide={onOpenFullGuide}
            hasFullSheet={hasFullSheet}
          />

          {layout.showArrow ? (
            <TooltipPointer
              placement={layout.placement}
              arrowLeft={layout.arrowLeft}
              arrowTop={layout.arrowTop}
              fillColor={arrowFillColor}
              borderColor={TooltipTokens.borderColor}
            />
          ) : null}
        </Animated.View>
      </View>
    </Modal>
  );
}
