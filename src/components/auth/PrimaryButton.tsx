import React from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { ActivityIndicator, TouchableOpacity, TouchableOpacityProps } from 'react-native';
import { buttonTextVariants, buttonVariants } from '@/components/primitives/button';
import { Text } from '@/components/primitives/text';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';

interface PrimaryButtonProps extends TouchableOpacityProps {
  title: string;
  loading?: boolean;
  className?: string;
}

const AnimatedTouchableOpacity = Animated.createAnimatedComponent(TouchableOpacity);

export function PrimaryButton({
  title,
  loading = false,
  disabled,
  style,
  className,
  ...props
}: PrimaryButtonProps) {
  const theme = useTheme();
  const isDisabled = Boolean(disabled || loading);

  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn: NonNullable<TouchableOpacityProps['onPressIn']> = (e) => {
    // eslint-disable-next-line react-hooks/immutability
    scale.value = withSpring(0.97, { damping: 15, stiffness: 300 });
    props.onPressIn?.(e);
  };

  const handlePressOut: NonNullable<TouchableOpacityProps['onPressOut']> = (e) => {
    // eslint-disable-next-line react-hooks/immutability
    scale.value = withSpring(1, { damping: 15, stiffness: 300 });
    props.onPressOut?.(e);
  };

  return (
    <AnimatedTouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      className={cn(
        buttonVariants({ variant: 'default', size: 'default' }),
        'w-full mb-md',
        isDisabled && 'opacity-disabled shadow-none',
        className
      )}
      style={[animatedStyle, style]}
      disabled={isDisabled}
      activeOpacity={0.85}
      {...props}
    >
      {loading ? (
        <ActivityIndicator color={theme.onPrimary} />
      ) : (
        <Text className={cn(buttonTextVariants({ variant: 'default', size: 'default' }), 'tracking-wide')}>
          {title}
        </Text>
      )}
    </AnimatedTouchableOpacity>
  );
}
