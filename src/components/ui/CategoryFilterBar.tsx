import React from 'react';
import { FlatList, Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Text } from '@/components/primitives/text';
import { LayoutTokens, Spacing } from '@/constants/theme';
import { cn } from '@/lib/utils';

export interface CategoryFilterBarProps<T extends string = string> {
  categories: readonly T[];
  selectedCategory: T;
  onSelectCategory: (category: T) => void;
  accessibilityPrefix?: string;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  className?: string;
}

/**
 * Shared horizontally scrollable category filter chips with >=48dp touch targets.
 */
export function CategoryFilterBar<T extends string = string>({
  categories,
  selectedCategory,
  onSelectCategory,
  accessibilityPrefix = 'Filter category',
  style,
  contentContainerStyle,
  className,
}: CategoryFilterBarProps<T>) {
  return (
    <FlatList
      horizontal
      data={categories}
      keyExtractor={(item) => item}
      showsHorizontalScrollIndicator={false}
      className={className}
      style={style}
      contentContainerStyle={[styles.catList, contentContainerStyle]}
      renderItem={({ item }) => {
        const active = item === selectedCategory;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${accessibilityPrefix} ${item}`}
            onPress={() => onSelectCategory(item)}
            className="min-h-touch-min justify-center active:opacity-pressed"
          >
            <View
              className={cn(
                'min-h-touch-compact px-md py-1.5 rounded-full border items-center justify-center',
                active ? 'bg-selected border-brand' : 'bg-surface border-border'
              )}
            >
              <Text
                className={cn(
                  'text-caption font-semibold',
                  active ? 'text-brand font-bold' : 'text-foreground-secondary'
                )}
              >
                {item}
              </Text>
            </View>
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  catList: {
    paddingHorizontal: LayoutTokens.screenHorizontal,
    gap: Spacing.sm,
  },
});
