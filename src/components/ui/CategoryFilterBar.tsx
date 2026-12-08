import React from 'react';
import { View, Text, Pressable, FlatList, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { Colors, LayoutTokens, Radius, Spacing, TouchTargets, Typography } from '@/constants/theme';

export interface CategoryFilterBarProps<T extends string = string> {
  categories: readonly T[];
  selectedCategory: T;
  onSelectCategory: (category: T) => void;
  accessibilityPrefix?: string;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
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
}: CategoryFilterBarProps<T>) {
  return (
    <FlatList
      horizontal
      data={categories}
      keyExtractor={(item) => item}
      showsHorizontalScrollIndicator={false}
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
            style={({ pressed }) => [styles.catChipTouch, pressed && styles.pressed]}
          >
            <View style={[styles.catChip, active && styles.catChipActive]}>
              <Text style={[styles.catChipText, active && styles.catChipTextActive]}>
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
  catChipTouch: {
    minHeight: TouchTargets.min,
    justifyContent: 'center',
  },
  catChip: {
    minHeight: TouchTargets.compactVisual,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs + 2,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  catChipActive: {
    backgroundColor: Colors.light.selectedBg,
    borderColor: Colors.light.brand,
  },
  catChipText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  catChipTextActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
