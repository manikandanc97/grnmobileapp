import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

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
  const theme = useTheme();
  const [open, setOpen] = useState(initiallyOpen);
  const Icon = open ? ChevronUp : ChevronDown;

  return (
    <View className="mb-md border-t border-border">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        className="min-h-touch-min py-smd flex-row items-center justify-between gap-sm active:opacity-pressed"
      >
        <Text variant="default" className="flex-1 text-button text-brand">
          {title}
        </Text>
        <Icon size={IconSizes.md} color={theme.brand} />
      </Pressable>
      {open ? <View className="pt-sm">{children}</View> : null}
    </View>
  );
}
