import React, { ComponentRef, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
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
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { IconSizes, Spacing } from '@/constants/theme';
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

const DISMISS_DISTANCE_PX = 88;
const DISMISS_VELOCITY = 0.75;

export function BottomSheetModal({
  visible,
  title,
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

  const translateY = useSharedValue(360);
  const backdropProgress = useSharedValue(0);
  const isClosingRef = useRef(false);
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const outsideTapResponder = useOutsideTapDismiss(visible);

  const dismissibleRef = useRef(dismissible);
  const confirmOnDismissRef = useRef(confirmOnDismiss);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    dismissibleRef.current = dismissible;
  }, [dismissible]);

  useEffect(() => {
    confirmOnDismissRef.current = confirmOnDismiss;
  }, [confirmOnDismiss]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    resetExitAttempt({ dismissToast: true });
    if (visible) {
      isClosingRef.current = false;
      translateY.value = 320;
      backdropProgress.value = 0;
      translateY.value = withSpring(0, {
        damping: 26,
        stiffness: 280,
        mass: 0.9,
      });
      backdropProgress.value = withTiming(1, { duration: 180 });
      requestAnimationFrame(() => {
        scrollViewRef.current?.scrollTo({ y: 0, animated: false });
      });
    } else {
      inputFocusManager.dismissActiveInput();
    }
  }, [visible, translateY, backdropProgress]);

  useEffect(() => {
    if (!visible || scrollResetKey === undefined) return;
    requestAnimationFrame(() => {
      scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    });
  }, [visible, scrollResetKey]);

  const closeTargetY = Math.max(420, resolvedMaxHeight + bottomInset + 40);

  const invokeOnClose = useCallback(() => {
    onCloseRef.current();
  }, []);

  const triggerClose = useCallback(() => {
    if (!dismissibleRef.current || isClosingRef.current) return;
    inputFocusManager.dismissActiveInput();
    if (confirmOnDismissRef.current) {
      // eslint-disable-next-line react-hooks/immutability
      translateY.value = withSpring(0, { damping: 26, stiffness: 280 });
      // eslint-disable-next-line react-hooks/immutability
      backdropProgress.value = withTiming(1, { duration: 140 });
      onCloseRef.current();
      return;
    }

    isClosingRef.current = true;
    backdropProgress.value = withTiming(0, { duration: 150 });
    translateY.value = withTiming(closeTargetY, { duration: 160 }, (finished) => {
      if (finished) {
        runOnJS(invokeOnClose)();
      }
    });
  }, [translateY, backdropProgress, closeTargetY, invokeOnClose]);

  const panResponder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) => {
          if (!dismissibleRef.current || isClosingRef.current) return false;
          return (
            gestureState.dy > 6 &&
            Math.abs(gestureState.dy) > Math.abs(gestureState.dx) * 1.25
          );
        },
        onPanResponderMove: (_, gestureState) => {
          if (!dismissibleRef.current || isClosingRef.current) return;
          const clampedY = Math.max(0, gestureState.dy);
          // eslint-disable-next-line react-hooks/immutability
          translateY.value = clampedY;
          // eslint-disable-next-line react-hooks/immutability
          backdropProgress.value = Math.max(0, 1 - clampedY / 320);
        },
        onPanResponderRelease: (_, gestureState) => {
          if (!dismissibleRef.current || isClosingRef.current) return;
          if (gestureState.dy > DISMISS_DISTANCE_PX || gestureState.vy > DISMISS_VELOCITY) {
            triggerClose();
          } else {
            // eslint-disable-next-line react-hooks/immutability
            translateY.value = withSpring(0, { damping: 24, stiffness: 280 });
            // eslint-disable-next-line react-hooks/immutability
            backdropProgress.value = withTiming(1, { duration: 140 });
          }
        },
        onPanResponderTerminate: () => {
          // eslint-disable-next-line react-hooks/immutability
          translateY.value = withSpring(0, { damping: 24, stiffness: 280 });
          // eslint-disable-next-line react-hooks/immutability
          backdropProgress.value = withTiming(1, { duration: 140 });
        },
      }),
    [translateY, backdropProgress, triggerClose],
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
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      className="shrink"
      contentContainerClassName={cn('pb-sm', scrollContentClassName)}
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
        onPress={dismissible && dismissOnBackdropPress ? triggerClose : undefined}
        accessible={false}
        importantForAccessibility="no"
      />
      <Animated.View
        {...outsideTapResponder}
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
        <View {...panResponder.panHandlers}>
          <View className="w-11 h-1 rounded-full bg-border-strong self-center mb-sm" />
          {showHeader ? (
            <View className="flex-row items-start justify-between pb-smd border-b border-border-subtle mb-sm gap-xs">
              {onBack ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={backAccessibilityLabel}
                  disabled={!dismissible}
                  onPress={onBack}
                  className="w-touch-min h-touch-min items-center justify-center -ml-sm active:opacity-pressed"
                >
                  <AppIcon name="back" size={IconSizes.md} tone="brand" />
                </Pressable>
              ) : null}
              <View className="flex-1 min-w-0 pt-0.5">
                <Text
                  variant="h4"
                  className="text-heading"
                  accessibilityRole="header"
                  numberOfLines={titleNumberOfLines > 0 ? titleNumberOfLines : undefined}
                >
                  {title}
                </Text>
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
                onPress={triggerClose}
                className={cn(
                  'w-touch-min h-touch-min items-center justify-center -mr-sm active:opacity-pressed',
                  !dismissible && 'opacity-disabled',
                )}
              >
                <AppIcon name="close" size={IconSizes.md} tone="secondary" />
              </Pressable>
            </View>
          ) : null}
        </View>

        {bodyContent}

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
        onRequestClose={() => {
          if (dismissible) triggerClose();
        }}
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
