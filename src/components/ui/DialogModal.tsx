import React, { useCallback, useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { Spacing } from '@/constants/theme';
import { MotionDurations, MotionScales } from '@/constants/motion';
import {
  inputFocusManager,
  ModalFocusScopeContext,
  useOutsideTapDismiss,
} from '@/lib/inputFocusManager';
import { cn } from '@/lib/utils';

export interface DialogModalProps {
  visible: boolean;
  onDismiss: () => void;
  dismissable?: boolean;
  backdropOpacity?: number;
  cardClassName?: string;
  testID?: string;
  children: React.ReactNode;
}

export function DialogModal({
  visible,
  onDismiss,
  dismissable = true,
  backdropOpacity = 0.45,
  cardClassName,
  testID,
  children,
}: DialogModalProps) {
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === 'web';
  const reducedMotion = useReducedMotion();
  const [backdropAnim] = useState(() => new Animated.Value(isWeb ? 1 : 0));
  const [cardScaleAnim] = useState(() => new Animated.Value(1));
  const [cardFadeAnim] = useState(() => new Animated.Value(isWeb ? 1 : 0));
  const outsideTapResponder = useOutsideTapDismiss(visible);

  const startEnterAnimation = useCallback(() => {
    if (isWeb) return;
    if (reducedMotion) {
      backdropAnim.setValue(0);
      cardScaleAnim.setValue(1);
      cardFadeAnim.setValue(0);
      Animated.parallel([
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: MotionDurations.reducedMotion,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(cardFadeAnim, {
          toValue: 1,
          duration: MotionDurations.reducedMotion,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
      ]).start();
      return;
    }

    backdropAnim.setValue(0);
    cardScaleAnim.setValue(MotionScales.dialogInitial);
    cardFadeAnim.setValue(0);

    Animated.parallel([
      Animated.timing(backdropAnim, {
        toValue: 1,
        duration: MotionDurations.dialogEnter,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(cardFadeAnim, {
        toValue: 1,
        duration: MotionDurations.dialogFade,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(cardScaleAnim, {
        toValue: 1,
        duration: MotionDurations.dialogEnter,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [isWeb, reducedMotion, backdropAnim, cardFadeAnim, cardScaleAnim]);

  useEffect(() => {
    inputFocusManager.dismissActiveInput();
    if (visible) {
      startEnterAnimation();
    }
  }, [visible, startEnterAnimation]);

  const handleRequestClose = useCallback(() => {
    if (!dismissable) return;
    onDismiss();
  }, [dismissable, onDismiss]);

  if (!visible) return null;

  return (
    <ModalFocusScopeContext.Provider value={visible}>
      <Modal
      transparent
      visible={visible}
      animationType="none"
      onRequestClose={handleRequestClose}
      statusBarTranslucent
      testID={testID}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <View
          className="flex-1 justify-center items-center"
          style={{
            paddingTop: Math.max(insets.top, Spacing.md),
            paddingBottom: Math.max(insets.bottom, Spacing.md),
            paddingLeft: Math.max(insets.left, Spacing.mdl),
            paddingRight: Math.max(insets.right, Spacing.mdl),
          }}
          accessibilityViewIsModal
          aria-modal={true}
          accessibilityRole="alert"
        >
          <Animated.View
            pointerEvents={dismissable ? 'auto' : 'none'}
            className="bg-foreground"
            style={[
              StyleSheet.absoluteFill,
              {
                opacity: backdropAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, backdropOpacity],
                }),
              },
            ]}
          >
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={handleRequestClose}
              accessible={false}
              importantForAccessibility="no"
            />
          </Animated.View>

          <Animated.View
            {...outsideTapResponder}
            className={cn(
              'w-full max-w-dialog bg-surface rounded-dialog p-lg border border-border-subtle shadow-lg',
              cardClassName
            )}
            style={{
              opacity: cardFadeAnim,
              transform: [{ scale: cardScaleAnim }],
            }}
          >
            {children}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
    </ModalFocusScopeContext.Provider>
  );
}
