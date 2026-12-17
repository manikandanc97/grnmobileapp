import React from 'react';
import { Pressable, StyleProp, View, ViewStyle } from 'react-native';
import { Search, X } from 'lucide-react-native';
import { Input } from '@/components/primitives/input';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';

export interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  onClear?: () => void;
  style?: StyleProp<ViewStyle>;
  className?: string;
}

export function SearchBar({
  value,
  onChangeText,
  placeholder = 'Search...',
  onClear,
  style,
  className,
}: SearchBarProps) {
  const theme = useTheme();
  const handleClear = onClear ?? (() => onChangeText(''));
  const showClear = value.length > 0;

  return (
    <View
      style={style}
      className={cn(
        'flex-row items-center bg-surface-muted border border-border rounded-input px-input-px min-h-input-height',
        className
      )}
    >
      <View className="mr-sm">
        <Search size={IconSizes.md} color={theme.textSecondary} />
      </View>
      <Input
        className="flex-1 border-0 bg-transparent shadow-none px-0 h-auto min-h-input-height"
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.textMuted}
        accessibilityLabel={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
      />
      {showClear ? (
        <Pressable
          onPress={handleClear}
          className="w-7 h-7 rounded-full bg-border items-center justify-center ml-xs active:opacity-pressed"
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
        >
          <X size={14} color={theme.textSecondary} strokeWidth={2.2} />
        </Pressable>
      ) : null}
    </View>
  );
}
