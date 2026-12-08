import React from 'react';
import { View, TextInput, StyleSheet, Pressable, ViewStyle } from 'react-native';
import { Search, X } from 'lucide-react-native';
import { Typography, Spacing, Radius, Colors, InputTokens } from '@/constants/theme';

export interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  onClear?: () => void;
  style?: ViewStyle;
}

export function SearchBar({
  value,
  onChangeText,
  placeholder = 'Search...',
  onClear,
  style,
}: SearchBarProps) {
  const handleClear = onClear ?? (() => onChangeText(''));
  const showClear = value.length > 0;

  return (
    <View style={[styles.container, style]}>
      <Search size={18} color={Colors.light.textSecondary} style={styles.icon} />
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={Colors.light.textMuted}
        accessibilityLabel={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
      />
      {showClear && (
        <Pressable
          onPress={handleClear}
          style={styles.clearBtn}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
        >
          <X size={14} color={Colors.light.textSecondary} strokeWidth={2.2} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: InputTokens.borderRadius,
    paddingHorizontal: InputTokens.paddingHorizontal,
    minHeight: InputTokens.minHeight,
  },
  icon: {
    marginRight: Spacing.sm,
  },
  input: {
    flex: 1,
    minHeight: InputTokens.minHeight - 2,
    ...Typography.body,
    color: Colors.light.text,
    paddingVertical: 0,
  },
  clearBtn: {
    width: 28,
    height: 28,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: Spacing.xs,
  },
});
