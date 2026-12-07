import React from 'react';
import {
  Pressable,
  Text,
  StyleSheet,
  View,
  ActivityIndicator,
  StyleProp,
  ViewStyle,
  TextStyle,
  Insets,
} from 'react-native';
import { Colors, Typography, ButtonTokens, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type AppButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'destructive'
  | 'danger'
  | 'text'
  | 'ghost'
  | 'icon';

export type AppButtonSize = 'standard' | 'compact';

export interface AppButtonProps {
  title?: string;
  onPress: () => void;
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  icon?: React.ReactNode;
  loading?: boolean;
  loadingText?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
  hitSlop?: Insets | number;
  testID?: string;
}

const COMPACT_HIT_SLOP: Insets = { top: 6, bottom: 6, left: 6, right: 6 };

export function AppButton({
  title = '',
  onPress,
  variant = 'primary',
  size = 'standard',
  icon,
  loading = false,
  loadingText,
  disabled = false,
  fullWidth = false,
  style,
  textStyle,
  accessibilityLabel,
  hitSlop,
  testID,
}: AppButtonProps) {
  const theme = useTheme();
  const normalizedVariant =
    variant === 'danger' ? 'destructive' : variant === 'ghost' ? 'text' : variant;

  const isLightText = normalizedVariant === 'primary' || normalizedVariant === 'destructive';
  const isDestructiveOutline = false;
  const isCompact = size === 'compact';
  const isIconOnly = normalizedVariant === 'icon';

  const resolvedHitSlop = hitSlop ?? (isCompact ? COMPACT_HIT_SLOP : undefined);

  const labelColor = isLightText
    ? theme.onPrimary
    : normalizedVariant === 'secondary'
      ? theme.text
      : isDestructiveOutline
        ? theme.error
        : theme.brand;

  const variantStyle: ViewStyle =
    normalizedVariant === 'primary'
      ? { backgroundColor: theme.brand }
      : normalizedVariant === 'destructive'
        ? { backgroundColor: theme.error }
        : normalizedVariant === 'secondary'
          ? { backgroundColor: theme.surfaceMuted, borderWidth: 1, borderColor: theme.border }
          : normalizedVariant === 'outline'
            ? { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.borderStrong }
            : normalizedVariant === 'icon'
              ? { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border }
              : { backgroundColor: 'transparent' };

  const displayTitle = loading ? (loadingText ?? (title || 'Saving…')) : title;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: Boolean(disabled || loading), busy: loading }}
      onPress={onPress}
      disabled={disabled || loading}
      hitSlop={resolvedHitSlop}
      style={({ pressed }) => [
        styles.button,
        isCompact ? styles.compact : styles.standard,
        isIconOnly && (isCompact ? styles.iconOnlyCompact : styles.iconOnlyStandard),
        fullWidth && styles.fullWidth,
        variantStyle,
        style,
        pressed && !disabled && !loading && styles.pressed,
        (disabled || loading) && styles.disabled,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={labelColor} />
      ) : icon ? (
        <View style={styles.iconWrap}>{icon}</View>
      ) : null}
      {!isIconOnly && Boolean(displayTitle) ? (
        <Text
          numberOfLines={2}
          style={[
            isCompact ? styles.textCompact : styles.textStandard,
            { color: labelColor },
            textStyle,
          ]}
        >
          {displayTitle}
        </Text>
      ) : null}
    </Pressable>
  );
}

export const Button = AppButton;

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  standard: {
    minHeight: ButtonTokens.standardHeight,
    paddingHorizontal: ButtonTokens.paddingHorizontal,
    paddingVertical: 12,
    borderRadius: ButtonTokens.borderRadius,
    gap: ButtonTokens.iconGap,
  },
  compact: {
    minHeight: ButtonTokens.compactHeight,
    paddingHorizontal: ButtonTokens.compactPaddingHorizontal,
    paddingVertical: 6,
    borderRadius: ButtonTokens.compactBorderRadius,
    gap: ButtonTokens.compactIconGap,
  },
  iconOnlyStandard: {
    width: ButtonTokens.standardHeight,
    paddingHorizontal: 0,
  },
  iconOnlyCompact: {
    width: ButtonTokens.compactHeight,
    paddingHorizontal: 0,
  },
  fullWidth: {
    width: '100%',
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  textStandard: {
    ...Typography.button,
    flexShrink: 1,
    textAlign: 'center',
  },
  textCompact: {
    ...Typography.buttonCompact,
    flexShrink: 1,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: ButtonTokens.disabledOpacity,
  },
});

export { Colors, Radius };
