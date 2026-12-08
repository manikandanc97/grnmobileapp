import React, { useCallback, useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react-native';
import {
  appDialog,
  AppDialogButton,
  AppDialogOptions,
  AppDialogTone,
} from '@/lib/appDialog';
import {
  Colors,
  Radius,
  Shadows,
  Spacing,
  TouchTargets,
  Typography,
} from '@/constants/theme';
import { UiStyles } from '@/constants/uiStyles';

function getToneVisuals(tone: AppDialogTone) {
  switch (tone) {
    case 'error':
      return {
        icon: <AlertCircle size={28} color={Colors.light.error} strokeWidth={2.2} />,
        iconBg: Colors.light.errorBg,
      };
    case 'warning':
      return {
        icon: <AlertTriangle size={28} color={Colors.light.warning} strokeWidth={2.2} />,
        iconBg: Colors.light.warningBg,
      };
    case 'success':
      return {
        icon: <CheckCircle2 size={28} color={Colors.light.success} strokeWidth={2.2} />,
        iconBg: Colors.light.successBg,
      };
    default:
      return {
        icon: <Info size={28} color={Colors.light.brand} strokeWidth={2.2} />,
        iconBg: Colors.light.brandBg,
      };
  }
}

export function AppDialogHost() {
  const insets = useSafeAreaInsets();
  const [dialog, setDialog] = useState<AppDialogOptions | null>(() =>
    appDialog.getActive()
  );

  const isWeb = Platform.OS === 'web';
  const [backdropAnim] = useState(() => new Animated.Value(isWeb ? 1 : 0));
  const [cardScaleAnim] = useState(() => new Animated.Value(1));
  const [cardFadeAnim] = useState(() => new Animated.Value(isWeb ? 1 : 0));

  useEffect(() => {
    return appDialog.subscribe((next) => {
      setDialog(next);
    });
  }, []);

  const startEnterAnimation = useCallback(() => {
    if (isWeb) return;
    backdropAnim.setValue(0);
    cardScaleAnim.setValue(0.95);
    cardFadeAnim.setValue(0);

    Animated.parallel([
      Animated.timing(backdropAnim, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(cardFadeAnim, {
        toValue: 1,
        duration: 160,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(cardScaleAnim, {
        toValue: 1,
        duration: 200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [isWeb, backdropAnim, cardFadeAnim, cardScaleAnim]);

  useEffect(() => {
    if (dialog) {
      Keyboard.dismiss();
      startEnterAnimation();
    }
  }, [dialog, startEnterAnimation]);

  const handlePressButton = useCallback((btn?: AppDialogButton) => {
    const callback = btn?.onPress;
    appDialog.dismiss();
    if (callback) {
      callback();
    }
  }, []);

  const handleBackdropOrBack = useCallback(() => {
    if (!dialog || dialog.cancelable === false) return;
    const cancelBtn = dialog.buttons?.find((b) => b.style === 'cancel');
    handlePressButton(cancelBtn);
  }, [dialog, handlePressButton]);

  if (!dialog) return null;

  const tone = dialog.tone || 'info';
  const visuals = getToneVisuals(tone);
  const buttons =
    dialog.buttons && dialog.buttons.length > 0
      ? dialog.buttons
      : [{ text: 'OK', style: 'default' as const }];

  const isVerticalLayout =
    buttons.length > 2 ||
    buttons.some((b) => b.text.length > 16);

  return (
    <Modal
      transparent
      visible={Boolean(dialog)}
      animationType="none"
      onRequestClose={handleBackdropOrBack}
      statusBarTranslucent
      testID="app-dialog"
    >
      <View
        style={[
          styles.container,
          {
            paddingTop: Math.max(insets.top, 16),
            paddingBottom: Math.max(insets.bottom, 16),
            paddingLeft: Math.max(insets.left, 20),
            paddingRight: Math.max(insets.right, 20),
          },
        ]}
        accessibilityViewIsModal
        aria-modal={true}
        accessibilityRole="alert"
      >
        <Animated.View
          style={[
            styles.backdrop,
            {
              opacity: backdropAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [0, 0.45],
              }),
            },
          ]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleBackdropOrBack}
            accessible={false}
            importantForAccessibility="no"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.dialogCard,
            {
              opacity: cardFadeAnim,
              transform: [{ scale: cardScaleAnim }],
            },
          ]}
        >
          <View style={[styles.iconWrapper, { backgroundColor: visuals.iconBg }]}>
            {visuals.icon}
          </View>

          <Text style={styles.title} accessibilityRole="header">
            {dialog.title}
          </Text>

          {dialog.message ? (
            <Text style={styles.message} accessibilityRole="text">
              {dialog.message}
            </Text>
          ) : null}

          <View
            style={[
              styles.buttonContainer,
              isVerticalLayout ? styles.buttonColumn : styles.buttonRow,
            ]}
          >
            {buttons.map((btn, idx) => {
              const isCancel = btn.style === 'cancel';
              const isDestructive = btn.style === 'destructive';
              const isPrimary = !isCancel && !isDestructive;

              return (
                <Pressable
                  key={`${btn.text}-${idx}`}
                  testID={`app-dialog-btn-${idx}`}
                  style={({ pressed }) => [
                    styles.buttonBase,
                    isVerticalLayout ? styles.buttonVertical : styles.buttonHorizontal,
                    isCancel && styles.cancelButton,
                    isDestructive && styles.destructiveButton,
                    isPrimary && styles.primaryButton,
                    pressed && styles.buttonPressed,
                  ]}
                  onPress={() => handlePressButton(btn)}
                  accessibilityRole="button"
                  accessibilityLabel={btn.text}
                >
                  <Text
                    style={[
                      styles.buttonTextBase,
                      isCancel && styles.cancelButtonText,
                      (isDestructive || isPrimary) && styles.solidButtonText,
                    ]}
                  >
                    {btn.text}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.light.text,
  },
  dialogCard: {
    ...UiStyles.card,
    width: '100%',
    maxWidth: 340,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.lg,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
    ...Shadows.lg,
  },
  iconWrapper: {
    width: 54,
    height: 54,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  title: {
    ...Typography.sectionTitle,
    color: Colors.light.text,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  message: {
    ...Typography.body,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.lg,
    paddingHorizontal: Spacing.xs,
  },
  buttonContainer: {
    width: '100%',
    gap: Spacing.sm,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  buttonColumn: {
    flexDirection: 'column',
    gap: Spacing.sm,
  },
  buttonBase: {
    minHeight: TouchTargets.min,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonHorizontal: {
    flex: 1,
  },
  buttonVertical: {
    width: '100%',
  },
  cancelButton: {
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  primaryButton: {
    backgroundColor: Colors.light.brand,
  },
  destructiveButton: {
    backgroundColor: Colors.light.error,
  },
  buttonPressed: {
    opacity: 0.85,
  },
  buttonTextBase: {
    ...Typography.button,
    textAlign: 'center',
  },
  cancelButtonText: {
    color: Colors.light.text,
  },
  solidButtonText: {
    color: Colors.light.surface,
  },
});
