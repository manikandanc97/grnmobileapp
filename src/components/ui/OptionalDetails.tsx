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
  forceOpen = false,
  title = 'More details (optional)',
  testID,
}: {
  children: React.ReactNode;
  initiallyOpen?: boolean;
  forceOpen?: boolean;
  title?: string;
  testID?: string;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const reducedMotion = useReducedMotion();
  const isOpen = open || forceOpen;

  return (
    <View className="mb-smd border-t border-border-subtle" testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        onPress={() => setOpen((value) => !value)}
        className="min-h-touch-min py-sm flex-row items-center justify-between gap-sm active:opacity-pressed"
      >
        <Text variant="default" className="flex-1 text-button text-brand">
          {title}
        </Text>
        <AppIcon name={isOpen ? 'collapse' : 'expand'} size={IconSizes.md} tone="brand" />
      </Pressable>
      {isOpen ? (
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
