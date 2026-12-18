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
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedControlOption<T>[];
  value: T;
  onChange: (key: T) => void;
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
  style,
  className,
  testID,
}: SegmentedControlProps<T>) {
  return (
    <View
      accessibilityRole="tablist"
      testID={testID}
      style={style}
      className={cn(
        'flex-row items-center bg-surface-muted border border-border rounded-md p-xs gap-xs',
        className,
      )}
    >
      {options.map((option) => {
        const isActive = option.key === value;
        const isDisabled = Boolean(option.disabled);

        return (
          <Pressable
            key={option.key}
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
              'flex-1 min-h-touch-compact rounded-sm px-smd py-xs flex-row items-center justify-center gap-1.5',
              isActive ? 'bg-primary' : 'bg-transparent',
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
                  ? 'text-tab-active text-on-primary'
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
