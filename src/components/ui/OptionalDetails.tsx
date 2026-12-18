import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { IconSizes } from '@/constants/theme';
import { MotionDurations } from '@/constants/motion';

/** Keeps secondary fields available without making every entry a long form. */
export function OptionalDetails({
  children,
  initiallyOpen = false,
  title = 'More details (optional)',
}: {
  children: React.ReactNode;
  initiallyOpen?: boolean;
  title?: string;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const reducedMotion = useReducedMotion();

  return (
    <View className="mb-smd border-t border-border-subtle">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        className="min-h-touch-min py-sm flex-row items-center justify-between gap-sm active:opacity-pressed"
      >
        <Text variant="default" className="flex-1 text-button text-brand">
          {title}
        </Text>
        <AppIcon name={open ? 'collapse' : 'expand'} size={IconSizes.md} tone="brand" />
      </Pressable>
      {open ? (
        <Animated.View
          entering={
            reducedMotion
              ? undefined
              : FadeIn.duration(MotionDurations.contentFade)
          }
          className="pt-xs"
        >
          {children}
        </Animated.View>
      ) : null}
    </View>
  );
}
