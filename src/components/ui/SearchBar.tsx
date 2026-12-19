import React, { ComponentRef, forwardRef, useEffect, useState } from 'react';
import { Platform, Pressable, StyleProp, TextInput, TextInputProps, View, ViewStyle } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Input } from '@/components/primitives/input';
import { ButtonTokens, IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useModalFocusScopeActive } from '@/lib/inputFocusManager';
import { cn } from '@/lib/utils';

export interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  onClear?: () => void;
  onFocus?: TextInputProps['onFocus'];
  onBlur?: TextInputProps['onBlur'];
  autoFocus?: boolean;
  editable?: boolean;
  style?: StyleProp<ViewStyle>;
  className?: string;
}

export const SearchBar = forwardRef<ComponentRef<typeof TextInput>, SearchBarProps>(
  function SearchBar(
    {
      value,
      onChangeText,
      placeholder = 'Search...',
      onClear,
      onFocus,
      onBlur,
      autoFocus,
      editable = true,
      style,
      className,
    },
    ref,
  ) {
    const theme = useTheme();
    const [isFocused, setIsFocused] = useState(false);
    const isScopeActive = useModalFocusScopeActive();
    const handleClear = onClear ?? (() => onChangeText(''));
    const showClear = value.length > 0;

    useEffect(() => {
      if (!isScopeActive && isFocused) {
        setIsFocused(false);
      }
    }, [isScopeActive, isFocused]);

    return (
      <View
        style={style}
        className={cn(
          'flex-row items-center bg-surface-muted border rounded-input px-input-px min-h-input-height',
          isFocused ? 'border-primary bg-surface' : 'border-border',
          className,
        )}
      >
        <View className="mr-sm">
          <AppIcon name="search" size={IconSizes.md} tone={isFocused ? 'primary' : 'secondary'} />
        </View>
        <Input
          ref={ref}
          className={cn(
            'flex-1 border-0 bg-transparent shadow-none px-0 h-auto min-h-input-height rounded-none',
            Platform.select({
              web: 'outline-none focus-visible:border-0 focus-visible:ring-0',
            }),
          )}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={theme.textMuted}
          accessibilityLabel={placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          autoFocus={autoFocus}
          editable={editable}
          onFocus={(e) => {
            setIsFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setIsFocused(false);
            onBlur?.(e);
          }}
        />
        {showClear ? (
          <Pressable
            onPress={handleClear}
            className="w-touch-min h-touch-min -mr-sm items-center justify-center active:opacity-pressed"
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <View className="w-7 h-7 rounded-full bg-border items-center justify-center">
              <AppIcon name="close" size={ButtonTokens.compactIconSize} tone="secondary" />
            </View>
          </Pressable>
        ) : null}
      </View>
    );
  },
);
