import React, {
  ComponentRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  LayoutChangeEvent,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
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
import { SheetMotionTokens, Spacing } from '@/constants/theme';
import { resetExitAttempt } from '@/lib/doubleBackExit';
import {
  inputFocusManager,
  ModalFocusScopeContext,
  useOutsideTapDismiss,
} from '@/lib/inputFocusManager';
import { cn } from '@/lib/utils';
import {
  computeBackdropProgressFromDrag,
  computeSheetDismissThreshold,
  shouldCaptureBodyDrag,
  shouldCaptureHeaderDrag,
  shouldDismissSheet,
} from '@/components/ui/bottomSheet/bottomSheetGestures';
import { BottomSheetHeader } from '@/components/ui/bottomSheet/BottomSheetHeader';
import {
  BottomSheetFlatList,
  BottomSheetScrollContext,
  BottomSheetScrollContextValue,
  BottomSheetScrollView,
  useBottomSheetScroll,
} from '@/components/ui/bottomSheet/BottomSheetScroll';

export {
  BottomSheetFlatList,
  BottomSheetScrollView,
  computeBackdropProgressFromDrag,
  computeSheetDismissThreshold,
  shouldCaptureBodyDrag,
  shouldCaptureHeaderDrag,
  shouldDismissSheet,
  useBottomSheetScroll,
};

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
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [modalContainerHeight, setModalContainerHeight] = useState(0);

  useEffect(() => {
    if (!visible || !keyboardAware) {
      return;
    }
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        setKeyboardHeight(Math.max(0, e.endCoordinates?.height ?? 0));
      },
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setKeyboardHeight(0);
      },
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible, keyboardAware]);

  const activeKeyboardHeight = visible && keyboardAware ? keyboardHeight : 0;
  const isKeyboardVisible = activeKeyboardHeight > 0;
  const androidModalAlreadyResized =
    Platform.OS === 'android' &&
    isKeyboardVisible &&
    modalContainerHeight > 0 &&
    modalContainerHeight <= windowHeight - activeKeyboardHeight + 24;
  const androidKeyboardPadding =
    Platform.OS === 'android' && isKeyboardVisible && !androidModalAlreadyResized
      ? activeKeyboardHeight
      : 0;
  const availableViewportHeight =
    Platform.OS === 'android' && androidModalAlreadyResized
      ? modalContainerHeight
      : Math.max(240, windowHeight - activeKeyboardHeight);

  const bottomInset = isKeyboardVisible ? Spacing.smd : Math.max(insets.bottom, Spacing.md);
  const resolvedMaxHeight = useMemo(() => {
    const safeCeiling = Math.max(240, availableViewportHeight - insets.top - Spacing.md);
    if (typeof maxHeight === 'number') {
      return Math.min(maxHeight, safeCeiling);
    }
    const pct = parseFloat(maxHeight);
    if (Number.isFinite(pct)) {
      const ratio = Math.min(0.92, Math.max(0.3, pct / 100));
      return Math.min(Math.round(windowHeight * ratio), safeCeiling);
    }
    return Math.min(Math.round(windowHeight * 0.88), safeCeiling);
  }, [maxHeight, windowHeight, availableViewportHeight, insets.top]);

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
      keyboardDismissMode="none"
      className="shrink min-h-0"
      style={{ flexGrow: 0, flexShrink: 1 }}
      contentContainerClassName={cn('pb-md', scrollContentClassName)}
    >
      {children}
    </ScrollView>
  ) : (
    children
  );

  const handleModalContainerLayout = useCallback((event: LayoutChangeEvent) => {
    const h = event.nativeEvent.layout.height;
    if (h > 0) {
      setModalContainerHeight(h);
    }
  }, []);

  const sheetTree = (
    <View
      onLayout={handleModalContainerLayout}
      className="flex-1 justify-end items-center"
      style={androidKeyboardPadding > 0 ? { paddingBottom: androidKeyboardPadding } : undefined}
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
        <BottomSheetHeader
          title={title}
          titleIcon={titleIcon}
          subtitle={subtitle}
          showHeader={showHeader}
          titleNumberOfLines={titleNumberOfLines}
          dismissible={dismissible}
          onBack={onBack}
          backAccessibilityLabel={backAccessibilityLabel}
          closeAccessibilityLabel={closeAccessibilityLabel}
          onClosePress={requestDismiss}
          panHandlers={headerPanResponder.panHandlers}
        />

        <View collapsable={false} className="shrink min-h-0 flex-initial" {...bodyPanResponder.panHandlers}>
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
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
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
