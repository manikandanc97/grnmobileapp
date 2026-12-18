import React from 'react';
import {
  ActivityIndicator,
  Insets,
  StyleProp,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import {
  Button as PrimitiveButton,
  type ButtonProps as PrimitiveButtonProps,
} from '@/components/primitives/button';
import { Text as PrimitiveText } from '@/components/primitives/text';
import { Colors, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';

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
  trailingIcon?: React.ReactNode;
  loading?: boolean;
  loadingText?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  className?: string;
  textClassName?: string;
  accessibilityLabel?: string;
  hitSlop?: Insets | number;
  testID?: string;
}

const COMPACT_HIT_SLOP: Insets = { top: 6, bottom: 6, left: 6, right: 6 };

const VARIANT_MAP: Record<AppButtonVariant, NonNullable<PrimitiveButtonProps['variant']>> = {
  primary: 'default',
  secondary: 'secondary',
  outline: 'outline',
  destructive: 'destructive',
  danger: 'destructive',
  text: 'ghost',
  ghost: 'ghost',
  icon: 'outline',
};

const VARIANT_CLASS_MAP: Partial<Record<AppButtonVariant, string>> = {
  secondary: 'border border-border shadow-none',
  outline: 'border-border-strong bg-surface shadow-none',
  icon: 'border-border bg-surface px-0 shadow-none',
};

export function AppButton({
  title = '',
  onPress,
  variant = 'primary',
  size = 'standard',
  icon,
  trailingIcon,
  loading = false,
  loadingText,
  disabled = false,
  fullWidth = false,
  style,
  textStyle,
  className,
  textClassName,
  accessibilityLabel,
  hitSlop,
  testID,
}: AppButtonProps) {
  const theme = useTheme();
  const isCompact = size === 'compact';
  const isIconOnly = variant === 'icon';
  const isDisabled = Boolean(disabled || loading);
  const primitiveVariant = VARIANT_MAP[variant];
  const primitiveSize: PrimitiveButtonProps['size'] = isIconOnly
    ? 'icon'
    : isCompact
      ? 'sm'
      : 'default';

  const spinnerColor =
    primitiveVariant === 'default' || primitiveVariant === 'destructive'
      ? theme.onPrimary
      : primitiveVariant === 'secondary'
        ? theme.text
        : theme.brand;

  const textToneClass =
    primitiveVariant === 'outline' && !isIconOnly
      ? 'text-brand'
      : primitiveVariant === 'ghost'
        ? 'text-brand'
        : undefined;

  const resolvedHitSlop = hitSlop ?? (isCompact ? COMPACT_HIT_SLOP : undefined);
  const displayTitle = loading ? (loadingText ?? (title || 'Saving…')) : title;

  return (
    <PrimitiveButton
      testID={testID}
      variant={primitiveVariant}
      size={primitiveSize}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      onPress={onPress}
      disabled={isDisabled}
      hitSlop={resolvedHitSlop}
      style={style}
      className={cn(
        'active:opacity-pressed',
        VARIANT_CLASS_MAP[variant],
        isIconOnly && isCompact && 'h-btn-compact-height w-btn-compact-height rounded-button-compact',
        fullWidth && 'w-full',
        className
      )}
    >
      {loading ? (
        <ActivityIndicator size="small" color={spinnerColor} />
      ) : icon ? (
        <View className="items-center justify-center">{icon}</View>
      ) : null}
      {!isIconOnly && Boolean(displayTitle) ? (
        <PrimitiveText
          numberOfLines={2}
          style={textStyle}
          className={cn('shrink text-center', textToneClass, textClassName)}
        >
          {displayTitle}
        </PrimitiveText>
      ) : null}
      {!loading && !isIconOnly && trailingIcon ? (
        <View className="items-center justify-center">{trailingIcon}</View>
      ) : null}
    </PrimitiveButton>
  );
}

export const Button = AppButton;

export { Colors, Radius };
