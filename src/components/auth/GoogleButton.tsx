import React from 'react';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { TouchableOpacity, TouchableOpacityProps, View } from 'react-native';
import { Image } from 'expo-image';
import { buttonTextVariants, buttonVariants } from '@/components/primitives/button';
import { Text } from '@/components/primitives/text';
import { MotionDurations, MotionEasings, MotionScales } from '@/constants/motion';
import { cn } from '@/lib/utils';

interface GoogleButtonProps extends TouchableOpacityProps {
  title?: string;
  loadingText?: string;
  loading?: boolean;
  className?: string;
}

const AnimatedTouchableOpacity = Animated.createAnimatedComponent(TouchableOpacity);

export function GoogleButton({
  title = 'Continue with Google',
  loadingText = 'Signing in...',
  loading = false,
  disabled,
  style,
  className,
  ...props
}: GoogleButtonProps) {
  const reducedMotion = useReducedMotion();
  const isDisabled = Boolean(disabled || loading);
  const displayTitle = loading ? loadingText : title;

  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn: NonNullable<TouchableOpacityProps['onPressIn']> = (e) => {
    if (!reducedMotion) {
      scale.set(
        withTiming(MotionScales.buttonPressed, {
          duration: MotionDurations.buttonPress,
          easing: MotionEasings.standard,
        }),
      );
    }
    props.onPressIn?.(e);
  };

  const handlePressOut: NonNullable<TouchableOpacityProps['onPressOut']> = (e) => {
    if (!reducedMotion) {
      scale.set(
        withTiming(1, {
          duration: MotionDurations.buttonPress,
          easing: MotionEasings.standard,
        }),
      );
    }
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
        buttonVariants({ variant: 'outline', size: 'default' }),
        'w-full mb-md shadow-none',
        isDisabled && 'opacity-disabled',
        className
      )}
      style={[animatedStyle, style]}
      disabled={isDisabled}
      activeOpacity={0.85}
      {...props}
    >
      <View className="flex-row items-center justify-center gap-sm">
        <Image
          source={require('../../../assets/images/google-icon.png')}
          style={{ width: 22, height: 22 }}
          contentFit="contain"
        />
        <Text className={buttonTextVariants({ variant: 'outline', size: 'default' })}>
          {displayTitle}
        </Text>
      </View>
    </AnimatedTouchableOpacity>
  );
}
