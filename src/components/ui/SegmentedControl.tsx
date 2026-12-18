import React from 'react';
import { Pressable, StyleProp, View, ViewStyle } from 'react-native';
import { Text } from '@/components/primitives/text';
import { cn } from '@/lib/utils';

export interface SegmentedControlOption<T extends string = string> {
  key: T;
  label: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  icon?: (active: boolean) => React.ReactNode;
  testID?: string;
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedControlOption<T>[];
  value: T;
  onChange: (key: T) => void;
  variant?: 'solid' | 'subtle';
  layout?: 'horizontal' | 'vertical';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  className?: string;
  testID?: string;
}

/**
 * Compact rounded segmented control using GRN design tokens.
 */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  variant = 'solid',
  layout = 'horizontal',
  disabled = false,
  style,
  className,
  testID,
}: SegmentedControlProps<T>) {
  const isSubtle = variant === 'subtle';
  const isVertical = layout === 'vertical';

  return (
    <View
      accessibilityRole="tablist"
      testID={testID}
      style={style}
      className={cn(
        'flex-row items-center bg-surface-muted border border-border-subtle rounded-input p-xs gap-xs',
        className,
      )}
    >
      {options.map((option) => {
        const isActive = option.key === value;
        const isDisabled = Boolean(disabled || option.disabled);

        return (
          <Pressable
            key={option.key}
            testID={option.testID}
            accessibilityRole="tab"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected: isActive, disabled: isDisabled }}
            disabled={isDisabled}
            onPress={() => {
              if (!isDisabled && !isActive) {
                onChange(option.key);
              }
            }}
            className={cn(
              'flex-1 rounded-sm items-center justify-center border',
              isVertical
                ? 'flex-col py-sm px-xs gap-xs min-h-touch-min'
                : 'flex-row px-sm py-xs gap-1.5 min-h-touch-compact',
              isActive
                ? isSubtle
                  ? 'bg-surface border-brand'
                  : 'bg-primary border-primary'
                : 'bg-transparent border-transparent',
              !isDisabled && 'active:opacity-pressed',
              isDisabled && 'opacity-disabled',
            )}
          >
            {option.icon ? (
              <View className="items-center justify-center shrink-0">
                {option.icon(isActive)}
              </View>
            ) : null}
            <Text
              numberOfLines={1}
              className={cn(
                'text-center shrink',
                isActive
                  ? isSubtle
                    ? 'text-tab-active text-brand'
                    : 'text-tab-active text-on-primary'
                  : 'text-tab text-foreground-secondary',
              )}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
