import { UiStyles } from '@/constants/uiStyles';
import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  Animated,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react-native';
import { toast, ToastOptions } from '@/lib/toast';
import { Colors, Typography, Radius, Shadows, Spacing, Fonts, IconSizes, HeaderTokens, TouchTargets } from '@/constants/theme';
import { MotionDurations, MotionSprings } from '@/constants/motion';

export function ToastBanner() {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const [activeToast, setActiveToast] = useState<ToastOptions | null>(() => toast.getActive());

  const [translateY] = useState(() => new Animated.Value(-120));
  const [opacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const unsubscribe = toast.subscribe((t) => {
      setActiveToast(t);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const useNativeDriver = Platform.OS !== 'web';
    let anim: Animated.CompositeAnimation;
    if (activeToast) {
      if (reducedMotion) {
        translateY.setValue(0);
        anim = Animated.timing(opacity, {
          toValue: 1,
          duration: MotionDurations.reducedMotion,
          useNativeDriver,
        });
      } else {
        anim = Animated.parallel([
          Animated.spring(translateY, {
            toValue: 0,
            useNativeDriver,
            ...MotionSprings.bannerEnter,
          }),
          Animated.timing(opacity, {
            toValue: 1,
            duration: MotionDurations.bannerEnter,
            useNativeDriver,
          }),
        ]);
      }
    } else if (reducedMotion) {
      anim = Animated.timing(opacity, {
        toValue: 0,
        duration: MotionDurations.reducedMotion,
        useNativeDriver,
      });
    } else {
      anim = Animated.parallel([
        Animated.timing(translateY, {
          toValue: -120,
          duration: MotionDurations.bannerExit,
          useNativeDriver,
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: MotionDurations.bannerExit,
          useNativeDriver,
        }),
      ]);
    }
    anim.start();
    return () => anim.stop();
  }, [activeToast, reducedMotion, translateY, opacity]);

  if (!activeToast) {
    return null;
  }

  const type = activeToast.type || 'info';

  const getTheme = () => {
    switch (type) {
      case 'success':
        return {
          icon: <CheckCircle2 size={IconSizes.md} color={Colors.light.success} strokeWidth={HeaderTokens.strokeWidth} />,
          iconBg: Colors.light.successBg,
          borderColor: Colors.light.border,
          accentColor: Colors.light.success,
        };
      case 'error':
        return {
          icon: <AlertCircle size={IconSizes.md} color={Colors.light.error} strokeWidth={HeaderTokens.strokeWidth} />,
          iconBg: Colors.light.errorBg,
          borderColor: Colors.light.border,
          accentColor: Colors.light.error,
        };
      case 'warning':
        return {
          icon: <AlertTriangle size={IconSizes.md} color={Colors.light.warning} strokeWidth={HeaderTokens.strokeWidth} />,
          iconBg: Colors.light.warningBg,
          borderColor: Colors.light.border,
          accentColor: Colors.light.accent,
        };
      default:
        return {
          icon: <Info size={IconSizes.md} color={Colors.light.primary} strokeWidth={HeaderTokens.strokeWidth} />,
          iconBg: Colors.light.primaryBg,
          borderColor: Colors.light.border,
          accentColor: Colors.light.primary,
        };
    }
  };

  const theme = getTheme();
  const topInset = Math.max(insets.top, 12);

  return (
    <Animated.View
      style={[
        styles.container,
        {
          top: topInset + (Platform.OS === 'ios' ? 8 : 12),
          transform: [{ translateY }],
          opacity,
        },
      ]}
      pointerEvents="box-none"
    >
      <Pressable
        style={[
          styles.toastCard,
          { borderColor: theme.borderColor, borderLeftColor: theme.accentColor },
        ]}
        onPress={() => toast.dismiss()}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${type} notification: ${activeToast.title}${activeToast.message ? `. ${activeToast.message}` : ''}`}
      >
        <View style={[styles.iconWrapper, { backgroundColor: theme.iconBg }]}>
          {theme.icon}
        </View>

        <View style={styles.content}>
          <Text style={styles.title} numberOfLines={1}>
            {activeToast.title}
          </Text>
          {activeToast.message ? (
            <Text style={styles.message} numberOfLines={2}>
              {activeToast.message}
            </Text>
          ) : null}
        </View>

        {activeToast.action ? (
          <Pressable
            style={[styles.actionBtn, { borderColor: theme.accentColor }]}
            accessibilityRole="button"
            accessibilityLabel={activeToast.action.label}
            onPress={() => {
              activeToast.action?.onPress();
              toast.dismiss();
            }}
          >
            <Text style={[styles.actionLabel, { color: theme.accentColor }]}>
              {activeToast.action.label}
            </Text>
          </Pressable>
        ) : (
          <Pressable
            style={styles.closeBtn}
            onPress={() => toast.dismiss()}
            accessibilityRole="button"
            accessibilityLabel="Close notification"
          >
            <X size={IconSizes.sm} color={Colors.light.textMuted} strokeWidth={HeaderTokens.strokeWidth} />
          </Pressable>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    zIndex: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastCard: {
    ...UiStyles.card,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderLeftWidth: 4,
    width: '100%',
    maxWidth: 440,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.smd,
    paddingHorizontal: Spacing.md,
    ...Shadows.lg,
  },
  iconWrapper: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.smd,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    ...Typography.cardTitle,
    fontFamily: Fonts?.sans,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'left',
  },
  message: {
    ...Typography.caption,
    fontFamily: Fonts?.sans,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    textAlign: 'left',
    marginTop: 2,
  },
  actionBtn: {
    borderWidth: 1,
    borderRadius: Radius.sm,
    minHeight: TouchTargets.min,
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    marginLeft: Spacing.sm,
  },
  actionLabel: {
    ...Typography.caption,
    fontFamily: Fonts?.sans,
    fontWeight: '700',
  },
  closeBtn: {
    minWidth: TouchTargets.min,
    minHeight: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -Spacing.sm,
  },
});
