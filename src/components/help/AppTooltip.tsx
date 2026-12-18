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
import Svg, { Polygon, Polyline } from 'react-native-svg';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes, Radius, TooltipTokens } from '@/constants/theme';
import { MotionDurations, MotionEasings, MotionScales } from '@/constants/motion';
import type { HelpCalculationData, HelpContentEntry } from '@/types/help';
import { cn } from '@/lib/utils';

export interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';

export interface ComputedTooltipLayout {
  placement: TooltipPlacement;
  left: number;
  top: number;
  width: number;
  arrowLeft: number;
  arrowTop: number;
  showArrow: boolean;
}

const TOOLTIP_MAX_WIDTH = 300;
const EDGE_MARGIN = 12;
const TRIGGER_GAP = 8;
const ARROW_WIDTH = 16;
const ARROW_HEIGHT = 8;
const CORNER_CLEARANCE = Radius.lg;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes anchored floating tooltip coordinates and pointer arrow alignment
 * while respecting safe areas, keyboard height, rounded corners, and screen boundaries.
 */
export function computeTooltipPosition(params: {
  anchor: AnchorRect;
  tooltipWidth: number;
  tooltipHeight: number;
  windowWidth: number;
  windowHeight: number;
  safeTop: number;
  safeBottom: number;
  safeLeft: number;
  safeRight: number;
  keyboardHeight: number;
}): ComputedTooltipLayout {
  const {
    anchor,
    tooltipWidth,
    tooltipHeight,
    windowWidth,
    windowHeight,
    safeTop,
    safeBottom,
    safeLeft,
    safeRight,
    keyboardHeight,
  } = params;

  const minX = safeLeft + EDGE_MARGIN;
  const maxX = Math.max(minX, windowWidth - safeRight - EDGE_MARGIN - tooltipWidth);
  const minY = safeTop + EDGE_MARGIN;
  const effectiveBottom = windowHeight - Math.max(safeBottom, keyboardHeight) - EDGE_MARGIN;
  const maxY = Math.max(minY, effectiveBottom - tooltipHeight);

  const anchorCenterX = anchor.x + anchor.width / 2;
  const anchorCenterY = anchor.y + anchor.height / 2;

  const spaceAbove = anchor.y - minY - TRIGGER_GAP - ARROW_HEIGHT;
  const spaceBelow = effectiveBottom - (anchor.y + anchor.height) - TRIGGER_GAP - ARROW_HEIGHT;

  let placement: TooltipPlacement = 'top';
  if (spaceAbove >= tooltipHeight) {
    placement = 'top';
  } else if (spaceBelow >= tooltipHeight) {
    placement = 'bottom';
  } else if (anchor.x - minX - TRIGGER_GAP - ARROW_HEIGHT >= tooltipWidth) {
    placement = 'left';
  } else if (
    windowWidth - safeRight - EDGE_MARGIN - (anchor.x + anchor.width) - TRIGGER_GAP - ARROW_HEIGHT >=
    tooltipWidth
  ) {
    placement = 'right';
  } else {
    placement = spaceBelow >= spaceAbove ? 'bottom' : 'top';
  }

  let left = clamp(anchorCenterX - tooltipWidth / 2, minX, maxX);
  let top = minY;
  let arrowLeft = clamp(
    anchorCenterX - left - ARROW_WIDTH / 2,
    CORNER_CLEARANCE,
    tooltipWidth - CORNER_CLEARANCE - ARROW_WIDTH,
  );
  let arrowTop = 0;

  if (placement === 'top') {
    top = clamp(anchor.y - tooltipHeight - TRIGGER_GAP - ARROW_HEIGHT, minY, maxY);
    arrowTop = tooltipHeight - 1;
  } else if (placement === 'bottom') {
    top = clamp(anchor.y + anchor.height + TRIGGER_GAP + ARROW_HEIGHT, minY, maxY);
    arrowTop = -(ARROW_HEIGHT - 1);
  } else if (placement === 'left') {
    left = clamp(anchor.x - tooltipWidth - TRIGGER_GAP - ARROW_HEIGHT, minX, maxX);
    top = clamp(anchorCenterY - tooltipHeight / 2, minY, maxY);
    arrowLeft = tooltipWidth - 1;
    arrowTop = clamp(
      anchorCenterY - top - ARROW_WIDTH / 2,
      CORNER_CLEARANCE,
      tooltipHeight - CORNER_CLEARANCE - ARROW_WIDTH,
    );
  } else {
    left = clamp(anchor.x + anchor.width + TRIGGER_GAP + ARROW_HEIGHT, minX, maxX);
    top = clamp(anchorCenterY - tooltipHeight / 2, minY, maxY);
    arrowLeft = -(ARROW_HEIGHT - 1);
    arrowTop = clamp(
      anchorCenterY - top - ARROW_WIDTH / 2,
      CORNER_CLEARANCE,
      tooltipHeight - CORNER_CLEARANCE - ARROW_WIDTH,
    );
  }

  const showArrow =
    placement === 'top'
      ? Math.abs(top + tooltipHeight - anchor.y) < 36
      : placement === 'bottom'
        ? Math.abs(top - (anchor.y + anchor.height)) < 36
        : true;

  return {
    placement,
    left,
    top,
    width: tooltipWidth,
    arrowLeft,
    arrowTop,
    showArrow,
  };
}

function TooltipPointer({
  placement,
  arrowLeft,
  arrowTop,
  fillColor,
  borderColor,
}: {
  placement: TooltipPlacement;
  arrowLeft: number;
  arrowTop: number;
  fillColor: string;
  borderColor: string;
}) {
  const isVertical = placement === 'top' || placement === 'bottom';
  const width = isVertical ? ARROW_WIDTH : ARROW_HEIGHT;
  const height = isVertical ? ARROW_HEIGHT : ARROW_WIDTH;

  let fillPoints = '';
  let strokePoints = '';

  if (placement === 'top') {
    fillPoints = `0,0 ${ARROW_WIDTH},0 ${ARROW_WIDTH / 2},${ARROW_HEIGHT}`;
    strokePoints = `0.5,0 ${ARROW_WIDTH / 2},${ARROW_HEIGHT - 0.5} ${ARROW_WIDTH - 0.5},0`;
  } else if (placement === 'bottom') {
    fillPoints = `0,${ARROW_HEIGHT} ${ARROW_WIDTH},${ARROW_HEIGHT} ${ARROW_WIDTH / 2},0`;
    strokePoints = `0.5,${ARROW_HEIGHT} ${ARROW_WIDTH / 2},0.5 ${ARROW_WIDTH - 0.5},${ARROW_HEIGHT}`;
  } else if (placement === 'left') {
    fillPoints = `0,0 ${ARROW_HEIGHT},${ARROW_WIDTH / 2} 0,${ARROW_WIDTH}`;
    strokePoints = `0,0.5 ${ARROW_HEIGHT - 0.5},${ARROW_WIDTH / 2} 0,${ARROW_WIDTH - 0.5}`;
  } else {
    fillPoints = `${ARROW_HEIGHT},0 0,${ARROW_WIDTH / 2} ${ARROW_HEIGHT},${ARROW_WIDTH}`;
    strokePoints = `${ARROW_HEIGHT},0.5 0.5,${ARROW_WIDTH / 2} ${ARROW_HEIGHT},${ARROW_WIDTH - 0.5}`;
  }

  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: arrowLeft,
        top: arrowTop,
        width,
        height,
        zIndex: 2,
      }}
    >
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <Polygon points={fillPoints} fill={fillColor} />
        <Polyline
          points={strokePoints}
          fill="none"
          stroke={borderColor}
          strokeWidth={1}
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}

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
    const available = windowWidth - insets.left - insets.right - EDGE_MARGIN * 2;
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
        ? layout.arrowTop + ARROW_WIDTH / 2 < headerHeight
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
          {/* Floating Tooltip Container */}
          <View
            className="rounded-lg overflow-hidden"
            style={{
              backgroundColor: TooltipTokens.bodyBg,
              borderWidth: 1,
              borderColor: TooltipTokens.borderColor,
              elevation: TooltipTokens.elevation,
            }}
          >
            {/* Medium Teal Header */}
            <View
              onLayout={handleHeaderLayout}
              className="px-smd py-sm flex-row items-center justify-between gap-sm"
              style={{
                backgroundColor: TooltipTokens.headerBg,
                borderBottomWidth: 1,
                borderBottomColor: TooltipTokens.headerDivider,
              }}
            >
              <View className="flex-row items-center gap-xs flex-1 min-w-0">
                <AppIcon
                  name={entry.icon}
                  size={IconSizes.sm}
                  color={TooltipTokens.headerText}
                />
                <Text
                  className="text-card-title font-semibold flex-1 min-w-0"
                  style={{ color: TooltipTokens.headerText }}
                  numberOfLines={2}
                >
                  {entry.title}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close tooltip"
                hitSlop={10}
                onPress={onClose}
                className="w-6 h-6 rounded-full items-center justify-center shrink-0 active:opacity-pressed"
                style={{ backgroundColor: TooltipTokens.headerCloseBg }}
              >
                <AppIcon name="close" size={14} color={TooltipTokens.headerText} />
              </Pressable>
            </View>

            {/* Soft Mint Teal Body */}
            <View className="px-smd py-sm gap-sm">
              <Text
                className="text-secondary leading-5"
                style={{ color: TooltipTokens.bodyText }}
              >
                {entry.tooltipSummary}
              </Text>

              {/* Clean White Calculation Section */}
              {activeCalc && activeCalc.rows.length > 0 ? (
                <View
                  className="rounded-md p-sm gap-xs"
                  style={{
                    backgroundColor: TooltipTokens.calcBg,
                    borderWidth: 1,
                    borderColor: TooltipTokens.calcDivider,
                  }}
                >
                  <View className="flex-row items-start gap-xs">
                    <View className="mt-0.5 shrink-0">
                      <AppIcon
                        name="calculator"
                        size={14}
                        color={TooltipTokens.calcHeading}
                      />
                    </View>
                    <Text
                      className="text-caption font-semibold flex-1 min-w-0 leading-4"
                      style={{ color: TooltipTokens.calcHeading }}
                    >
                      {activeCalc.formula}
                    </Text>
                  </View>

                  <View
                    className="pt-xs gap-xs"
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: TooltipTokens.calcDivider,
                    }}
                  >
                    {activeCalc.rows.slice(0, 4).map((row, idx) => (
                      <View
                        key={`${row.label}-${idx}`}
                        className={cn(
                          'flex-row items-start justify-between gap-sm',
                          row.isResult && 'pt-xs mt-0.5',
                        )}
                        style={
                          row.isResult
                            ? {
                                borderTopWidth: 1,
                                borderTopColor: TooltipTokens.calcDivider,
                              }
                            : undefined
                        }
                      >
                        <Text
                          className={cn(
                            'text-caption flex-1 min-w-0 leading-4',
                            row.isResult ? 'font-semibold' : 'font-normal',
                          )}
                          style={{
                            color: row.isResult
                              ? TooltipTokens.calcValue
                              : TooltipTokens.calcLabel,
                          }}
                        >
                          {row.operator ? `${row.operator} ` : ''}
                          {row.label}
                        </Text>
                        <Text
                          className="text-caption font-semibold tabular-nums shrink-0 text-right leading-4"
                          style={{
                            color: row.isResult
                              ? TooltipTokens.calcResult
                              : TooltipTokens.calcValue,
                          }}
                        >
                          {row.value}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : entry.tooltipFormula ? (
                <View
                  className="rounded-md px-sm py-xs flex-row items-start gap-xs"
                  style={{
                    backgroundColor: TooltipTokens.calcBg,
                    borderWidth: 1,
                    borderColor: TooltipTokens.calcDivider,
                  }}
                >
                  <View className="mt-0.5 shrink-0">
                    <AppIcon
                      name="calculator"
                      size={14}
                      color={TooltipTokens.calcHeading}
                    />
                  </View>
                  <Text
                    className="text-caption font-semibold flex-1 min-w-0 leading-4"
                    style={{ color: TooltipTokens.calcHeading }}
                  >
                    {entry.tooltipFormula}
                  </Text>
                </View>
              ) : null}

              {/* Medium Teal Workflow Action Button */}
              {hasFullSheet && onOpenFullGuide ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open full details for ${entry.title}`}
                  onPress={onOpenFullGuide}
                  className="rounded-button-compact px-smd py-xs flex-row items-center justify-between gap-sm active:opacity-pressed"
                  style={{ backgroundColor: TooltipTokens.actionBg }}
                >
                  <Text
                    className="text-caption font-semibold flex-1 min-w-0"
                    style={{ color: TooltipTokens.actionText }}
                  >
                    View full breakdown & workflow
                  </Text>
                  <AppIcon
                    name="navigateForward"
                    size={14}
                    color={TooltipTokens.actionText}
                  />
                </Pressable>
              ) : null}
            </View>
          </View>

          {/* Seamless SVG Pointer Arrow */}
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
