import React from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { ActivityIndicator, TouchableOpacity, TouchableOpacityProps, View } from 'react-native';
import { Image } from 'expo-image';
import { buttonTextVariants, buttonVariants } from '@/components/primitives/button';
import { Text } from '@/components/primitives/text';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';

interface GoogleButtonProps extends TouchableOpacityProps {
  title?: string;
  loading?: boolean;
  className?: string;
}

const AnimatedTouchableOpacity = Animated.createAnimatedComponent(TouchableOpacity);

export function GoogleButton({
  title = 'Continue with Google',
  loading = false,
  disabled,
  style,
  className,
  ...props
}: GoogleButtonProps) {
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
      {loading ? (
        <ActivityIndicator color={theme.text} />
      ) : (
        <View className="flex-row items-center justify-center gap-sm">
          <Image
            source={require('../../../assets/images/google-icon.png')}
            style={{ width: 22, height: 22 }}
            contentFit="contain"
          />
          <Text className={buttonTextVariants({ variant: 'outline', size: 'default' })}>
            {title}
          </Text>
        </View>
      )}
    </AnimatedTouchableOpacity>
  );
}
