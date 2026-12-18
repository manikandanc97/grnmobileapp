import React, {
  ComponentRef,
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import {
  FlatList,
  FlatListProps,
  KeyboardAvoidingView,
  LayoutChangeEvent,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  ScrollViewProps,
  StyleProp,
  useWindowDimensions,
  View,
  ViewStyle,
} from 'react-native';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { IconSizes, SheetMotionTokens, Spacing } from '@/constants/theme';
import { resetExitAttempt } from '@/lib/doubleBackExit';
import {
  inputFocusManager,
  ModalFocusScopeContext,
  useOutsideTapDismiss,
} from '@/lib/inputFocusManager';
import { cn } from '@/lib/utils';

export interface BottomSheetModalProps {
  visible: boolean;
  title: string;
  titleIcon?: React.ReactNode;
  subtitle?: string;
  onClose: () => void;
  onBack?: () => void;
  backAccessibilityLabel?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  scrollable?: boolean;
  scrollContentClassName?: string;
  closeAccessibilityLabel?: string;
  contentStyle?: StyleProp<ViewStyle>;
  contentClassName?: string;
  maxHeight?: `${number}%` | number;
  titleNumberOfLines?: number;
  scrollResetKey?: string | number | null;
  showHeader?: boolean;
  keyboardAware?: boolean;
  dismissible?: boolean;
  dismissOnBackdropPress?: boolean;
  confirmOnDismiss?: boolean;
  testID?: string;
}

interface BottomSheetScrollContextValue {
  updateScrollOffset: (y: number) => void;
}

const BottomSheetScrollContext = createContext<BottomSheetScrollContextValue | null>(null);

export function computeSheetDismissThreshold(sheetHeight: number): number {
  if (!Number.isFinite(sheetHeight) || sheetHeight <= 0) {
    return SheetMotionTokens.dismissDistancePx;
  }
  const scaled = Math.round(sheetHeight * SheetMotionTokens.dismissDistanceRatio);
  return Math.min(
    SheetMotionTokens.maxDismissDistancePx,
    Math.max(SheetMotionTokens.minDismissDistancePx, scaled),
  );
}

export function shouldDismissSheet(dy: number, vy: number, sheetHeight: number): boolean {
  const threshold = computeSheetDismissThreshold(sheetHeight);
  return (
    dy > threshold ||
    (vy > SheetMotionTokens.dismissVelocity && dy > SheetMotionTokens.minVelocityDragPx)
  );
}

export function computeBackdropProgressFromDrag(translateY: number, sheetHeight: number): number {
  const effectiveHeight = Math.max(Number.isFinite(sheetHeight) ? sheetHeight : 0, 240);
  const clampedY = Math.max(0, translateY);
  return Math.max(0, Math.min(1, 1 - clampedY / effectiveHeight));
}

export function shouldCaptureHeaderDrag(
  dx: number,
  dy: number,
  activeTouches: number,
  dismissible: boolean,
  isClosing: boolean,
): boolean {
  if (!dismissible || isClosing || activeTouches > 1) return false;
  return (
    dy > SheetMotionTokens.headerDragThresholdPx &&
    Math.abs(dy) > Math.abs(dx) * SheetMotionTokens.headerDirectionalRatio
  );
}

export function shouldCaptureBodyDrag(params: {
  dx: number;
  dy: number;
  activeTouches: number;
  dismissible: boolean;
  isClosing: boolean;
  scrollOffsetY: number;
  isInputFocused: boolean;
}): boolean {
  const { dx, dy, activeTouches, dismissible, isClosing, scrollOffsetY, isInputFocused } = params;
  if (!dismissible || isClosing || activeTouches > 1 || isInputFocused) return false;
  if (scrollOffsetY > SheetMotionTokens.topScrollTolerancePx) return false;
  return (
    dy > SheetMotionTokens.bodyDragThresholdPx &&
    Math.abs(dy) > Math.abs(dx) * SheetMotionTokens.bodyDirectionalRatio
  );
}

export function useBottomSheetScroll(options?: {
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}) {
  const ctx = useContext(BottomSheetScrollContext);
  const externalOnScroll = options?.onScroll;

  useEffect(() => {
    return () => {
      ctx?.updateScrollOffset(0);
    };
  }, [ctx]);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      ctx?.updateScrollOffset(event.nativeEvent.contentOffset.y);
      externalOnScroll?.(event);
    },
    [ctx, externalOnScroll],
  );

  return useMemo(
    () => ({
      onScroll,
      scrollEventThrottle: 16 as const,
      bounces: false as const,
      overScrollMode: 'never' as const,
    }),
    [onScroll],
  );
}

export const BottomSheetScrollView = forwardRef<
  ComponentRef<typeof ScrollView>,
  ScrollViewProps
>(function BottomSheetScrollView({ onScroll, ...props }, ref) {
  const scrollProps = useBottomSheetScroll({ onScroll });
  return <ScrollView ref={ref} {...props} {...scrollProps} />;
});

export function BottomSheetFlatList<ItemT>({
  onScroll,
  ...props
}: FlatListProps<ItemT>) {
  const scrollProps = useBottomSheetScroll({ onScroll });
  return <FlatList {...props} {...scrollProps} />;
}

export function BottomSheetModal({
  visible,
  title,
  titleIcon,
  subtitle,
  onClose,
  onBack,
  backAccessibilityLabel = 'Go back',
  children,
  footer,
  scrollable = false,
  scrollContentClassName,
  closeAccessibilityLabel = 'Close modal',
  contentStyle,
  contentClassName,
  maxHeight = '88%',
  titleNumberOfLines = 3,
  scrollResetKey,
  showHeader = true,
  keyboardAware = true,
  dismissible = true,
  dismissOnBackdropPress = true,
  confirmOnDismiss = false,
  testID,
}: BottomSheetModalProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const bottomInset = Math.max(insets.bottom, Spacing.md);
  const resolvedMaxHeight = useMemo(() => {
    if (typeof maxHeight === 'number') {
      return Math.min(maxHeight, Math.max(240, windowHeight - insets.top - Spacing.md));
    }
    const pct = parseFloat(maxHeight);
    if (Number.isFinite(pct)) {
      const ratio = Math.min(0.92, Math.max(0.3, pct / 100));
      return Math.min(
        Math.round(windowHeight * ratio),
        Math.max(240, windowHeight - insets.top - Spacing.md),
      );
    }
    return Math.round(windowHeight * 0.88);
  }, [maxHeight, windowHeight, insets.top]);

  const translateY = useSharedValue<number>(SheetMotionTokens.initialOffsetPx);
  const backdropProgress = useSharedValue<number>(0);

  const visibleRef = useRef(visible);
  const isClosingRef = useRef(false);
  const lastConfirmAtRef = useRef(0);
  const dragOriginYRef = useRef(0);
  const scrollOffsetRef = useRef(0);
  const sheetHeightRef = useRef(Math.min(resolvedMaxHeight, SheetMotionTokens.initialOffsetPx));
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const outsideTapResponder = useOutsideTapDismiss(visible);

  const dismissibleRef = useRef(dismissible);
  const confirmOnDismissRef = useRef(confirmOnDismiss);
  const scrollableRef = useRef(scrollable);
  const onCloseRef = useRef(onClose);
  const reducedMotionRef = useRef(reducedMotion);

  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    dismissibleRef.current = dismissible;
  }, [dismissible]);

  useEffect(() => {
    confirmOnDismissRef.current = confirmOnDismiss;
  }, [confirmOnDismiss]);

  useEffect(() => {
    scrollableRef.current = scrollable;
  }, [scrollable]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    resetExitAttempt({ dismissToast: true });
    if (visible) {
      isClosingRef.current = false;
      dragOriginYRef.current = 0;
      scrollOffsetRef.current = 0;
      const startOffset = Math.max(
        sheetHeightRef.current,
        SheetMotionTokens.initialOffsetPx,
      );
      if (reducedMotion) {
        translateY.value = 0;
        backdropProgress.value = withTiming(1, {
          duration: SheetMotionTokens.reducedMotionDurationMs,
        });
      } else {
        translateY.value = startOffset;
        backdropProgress.value = 0;
        translateY.value = withSpring(0, SheetMotionTokens.enterSpring);
        backdropProgress.value = withTiming(1, {
          duration: SheetMotionTokens.backdropEnterDurationMs,
        });
      }
      requestAnimationFrame(() => {
        scrollViewRef.current?.scrollTo({ y: 0, animated: false });
      });
    } else {
      isClosingRef.current = false;
      dragOriginYRef.current = 0;
      scrollOffsetRef.current = 0;
      translateY.value = SheetMotionTokens.initialOffsetPx;
      backdropProgress.value = 0;
      inputFocusManager.dismissActiveInput();
    }
  }, [visible, reducedMotion, translateY, backdropProgress]);

  useEffect(() => {
    if (!visible || scrollResetKey === undefined) return;
    scrollOffsetRef.current = 0;
    requestAnimationFrame(() => {
      scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    });
  }, [visible, scrollResetKey]);

  const snapBack = useCallback(() => {
    if (reducedMotionRef.current) {
      // eslint-disable-next-line react-hooks/immutability
      translateY.value = withTiming(0, { duration: SheetMotionTokens.reducedMotionDurationMs });
      // eslint-disable-next-line react-hooks/immutability
      backdropProgress.value = withTiming(1, {
        duration: SheetMotionTokens.reducedMotionDurationMs,
      });
      return;
    }
    translateY.value = withSpring(0, SheetMotionTokens.snapBackSpring);
    backdropProgress.value = withTiming(1, {
      duration: SheetMotionTokens.backdropSnapDurationMs,
    });
  }, [translateY, backdropProgress]);

  const invokeOnClose = useCallback(() => {
    if (!visibleRef.current) return;
    onCloseRef.current();
  }, []);

  const requestDismiss = useCallback(() => {
    if (!visibleRef.current || !dismissibleRef.current || isClosingRef.current) return;
    inputFocusManager.dismissActiveInput();

    if (confirmOnDismissRef.current) {
      snapBack();
      const now = Date.now();
      if (now - lastConfirmAtRef.current < 250) return;
      lastConfirmAtRef.current = now;
      onCloseRef.current();
      return;
    }

    isClosingRef.current = true;
    const closeTargetY = Math.max(
      SheetMotionTokens.initialOffsetPx,
      sheetHeightRef.current + bottomInset + 40,
      resolvedMaxHeight + bottomInset + 40,
    );
    const closeDuration = reducedMotionRef.current
      ? SheetMotionTokens.reducedMotionDurationMs
      : SheetMotionTokens.closeDurationMs;
    const backdropDuration = reducedMotionRef.current
      ? SheetMotionTokens.reducedMotionDurationMs
      : SheetMotionTokens.backdropCloseDurationMs;

    // eslint-disable-next-line react-hooks/immutability
    backdropProgress.value = withTiming(0, { duration: backdropDuration });
    // eslint-disable-next-line react-hooks/immutability
    translateY.value = withTiming(closeTargetY, { duration: closeDuration }, (finished) => {
      if (finished) {
        runOnJS(invokeOnClose)();
      }
    });
  }, [translateY, backdropProgress, bottomInset, resolvedMaxHeight, snapBack, invokeOnClose]);

  const handlePanGrant = useCallback((dy = 0) => {
    dragOriginYRef.current = Math.max(0, dy);
    inputFocusManager.dismissActiveInput();
  }, []);

  const handlePanMove = useCallback(
    (dy: number) => {
      if (!dismissibleRef.current || isClosingRef.current) return;
      const clampedY = Math.max(0, dy - dragOriginYRef.current);
      // eslint-disable-next-line react-hooks/immutability
      translateY.value = clampedY;
      // eslint-disable-next-line react-hooks/immutability
      backdropProgress.value = computeBackdropProgressFromDrag(clampedY, sheetHeightRef.current);
    },
    [translateY, backdropProgress],
  );

  const handlePanRelease = useCallback(
    (dy: number, vy: number) => {
      const effectiveDy = Math.max(0, dy - dragOriginYRef.current);
      dragOriginYRef.current = 0;
      if (!dismissibleRef.current || isClosingRef.current) return;
      if (shouldDismissSheet(effectiveDy, vy, sheetHeightRef.current)) {
        requestDismiss();
      } else {
        snapBack();
      }
    },
    [requestDismiss, snapBack],
  );

  const handlePanTerminate = useCallback(() => {
    dragOriginYRef.current = 0;
    snapBack();
  }, [snapBack]);

  const headerPanResponder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () =>
          dismissibleRef.current && !isClosingRef.current,
        onMoveShouldSetPanResponder: (_, gestureState) =>
          shouldCaptureHeaderDrag(
            gestureState.dx,
            gestureState.dy,
            gestureState.numberActiveTouches,
            dismissibleRef.current,
            isClosingRef.current,
          ),
        onMoveShouldSetPanResponderCapture: (_, gestureState) =>
          shouldCaptureHeaderDrag(
            gestureState.dx,
            gestureState.dy,
            gestureState.numberActiveTouches,
            dismissibleRef.current,
            isClosingRef.current,
          ),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (_, gestureState) => handlePanGrant(gestureState.dy),
        onPanResponderMove: (_, gestureState) => handlePanMove(gestureState.dy),
        onPanResponderRelease: (_, gestureState) =>
          handlePanRelease(gestureState.dy, gestureState.vy),
        onPanResponderTerminate: handlePanTerminate,
      }),
    [handlePanGrant, handlePanMove, handlePanRelease, handlePanTerminate],
  );

  const bodyPanResponder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () =>
          !scrollableRef.current &&
          dismissibleRef.current &&
          !isClosingRef.current &&
          !inputFocusManager.isAnyInputFocused(),
        onMoveShouldSetPanResponderCapture: (_, gestureState) =>
          shouldCaptureBodyDrag({
            dx: gestureState.dx,
            dy: gestureState.dy,
            activeTouches: gestureState.numberActiveTouches,
            dismissible: dismissibleRef.current,
            isClosing: isClosingRef.current,
            scrollOffsetY: scrollOffsetRef.current,
            isInputFocused: inputFocusManager.isAnyInputFocused(),
          }),
        onPanResponderTerminationRequest: () => scrollableRef.current,
        onPanResponderGrant: (_, gestureState) => handlePanGrant(gestureState.dy),
        onPanResponderMove: (_, gestureState) => handlePanMove(gestureState.dy),
        onPanResponderRelease: (_, gestureState) =>
          handlePanRelease(gestureState.dy, gestureState.vy),
        onPanResponderTerminate: handlePanTerminate,
      }),
    [handlePanGrant, handlePanMove, handlePanRelease, handlePanTerminate],
  );

  const handleSheetLayout = useCallback((event: LayoutChangeEvent) => {
    const measuredHeight = event.nativeEvent.layout.height;
    if (measuredHeight > 0) {
      sheetHeightRef.current = measuredHeight;
    }
  }, []);

  const updateScrollOffset = useCallback((y: number) => {
    scrollOffsetRef.current = Math.max(0, y);
  }, []);

  const scrollContextValue = useMemo<BottomSheetScrollContextValue>(
    () => ({ updateScrollOffset }),
    [updateScrollOffset],
  );

  const handleBuiltInScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollOffsetRef.current = Math.max(0, event.nativeEvent.contentOffset.y);
    },
    [],
  );

  const animatedSheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const animatedBackdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(backdropProgress.value, [0, 1], [0, 1]),
  }));

  const bodyContent = scrollable ? (
    <ScrollView
      ref={scrollViewRef}
      showsVerticalScrollIndicator={false}
      bounces={false}
      overScrollMode="never"
      nestedScrollEnabled
      scrollEventThrottle={16}
      onScroll={handleBuiltInScroll}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      className="shrink min-h-0"
      style={{ flexGrow: 0, flexShrink: 1 }}
      contentContainerClassName={cn('pb-md', scrollContentClassName)}
    >
      {children}
    </ScrollView>
  ) : (
    children
  );

  const sheetTree = (
    <View
      className="flex-1 justify-end items-center"
      accessibilityViewIsModal
      aria-modal={true}
    >
      <Animated.View
        style={animatedBackdropStyle}
        className="absolute inset-0 bg-backdrop"
        pointerEvents="none"
      />
      <Pressable
        className="flex-1 w-full"
        onPress={dismissible && dismissOnBackdropPress ? requestDismiss : undefined}
        accessible={false}
        importantForAccessibility="no"
      />
      <Animated.View
        {...outsideTapResponder}
        onLayout={handleSheetLayout}
        className={cn(
          'w-full bg-surface rounded-t-sheet px-modal pt-sm overflow-hidden',
          Platform.OS === 'web' && 'max-w-sheet-web',
          contentClassName,
        )}
        style={[
          {
            paddingBottom: footer ? 0 : bottomInset,
            maxHeight: resolvedMaxHeight,
          },
          animatedSheetStyle,
          contentStyle,
        ]}
      >
        <View collapsable={false} className="shrink-0" {...headerPanResponder.panHandlers}>
          <View className="py-xs mb-xs items-center">
            <View className="w-11 h-1 rounded-full bg-border-strong" />
          </View>
          {showHeader ? (
            <View className="flex-row items-start justify-between pb-smd border-b border-border-subtle mb-sm gap-xs">
              {onBack ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={backAccessibilityLabel}
                  disabled={!dismissible}
                  onPress={onBack}
                  className={cn(
                    'w-touch-min h-touch-min items-center justify-center -ml-sm active:opacity-pressed',
                    !dismissible && 'opacity-disabled',
                  )}
                >
                  <AppIcon name="back" size={IconSizes.md} tone="brand" />
                </Pressable>
              ) : null}
              <View className="flex-1 min-w-0 pt-0.5">
                <View className="flex-row items-center gap-xs">
                  {titleIcon ? <View className="shrink-0">{titleIcon}</View> : null}
                  <Text
                    variant="h4"
                    className="text-heading flex-1 min-w-0"
                    accessibilityRole="header"
                    numberOfLines={titleNumberOfLines > 0 ? titleNumberOfLines : undefined}
                  >
                    {title}
                  </Text>
                </View>
                {subtitle ? (
                  <Text
                    variant="muted"
                    className="text-foreground-secondary mt-0.5"
                    numberOfLines={2}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={closeAccessibilityLabel}
                disabled={!dismissible}
                onPress={requestDismiss}
                className={cn(
                  'w-touch-min h-touch-min items-center justify-center -mr-sm active:opacity-pressed',
                  !dismissible && 'opacity-disabled',
                )}
              >
                <View className="w-touch-compact h-touch-compact rounded-full bg-surface-muted border border-border-subtle items-center justify-center">
                  <AppIcon name="close" size={IconSizes.sm} tone="secondary" />
                </View>
              </Pressable>
            </View>
          ) : null}
        </View>

        <View collapsable={false} className="shrink min-h-0" {...bodyPanResponder.panHandlers}>
          <BottomSheetScrollContext.Provider value={scrollContextValue}>
            {bodyContent}
          </BottomSheetScrollContext.Provider>
        </View>

        {footer ? (
          <View
            className="border-t border-border-subtle pt-smd bg-surface"
            style={{ paddingBottom: bottomInset }}
          >
            {footer}
          </View>
        ) : null}
      </Animated.View>
    </View>
  );

  return (
    <ModalFocusScopeContext.Provider value={visible}>
      <Modal
        visible={visible}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={requestDismiss}
        testID={testID}
      >
        {keyboardAware ? (
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            className="flex-1"
          >
            {sheetTree}
          </KeyboardAvoidingView>
        ) : (
          sheetTree
        )}
      </Modal>
    </ModalFocusScopeContext.Provider>
  );
}
