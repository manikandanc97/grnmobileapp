import React, { ComponentRef, forwardRef, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native';
import { Text } from '@/components/primitives/text';
import { useFormContext } from '@/components/ui/KeyboardAwareForm';
import { TextField, type TextFieldProps } from '@/components/ui/TextField';
import { useTheme } from '@/hooks/use-theme';
import type { RankedSuggestion } from '@/lib/expenseSuggestions';
import { useModalFocusScopeActive } from '@/lib/inputFocusManager';
import { cn } from '@/lib/utils';

export interface AutocompleteFieldProps extends TextFieldProps {
  suggestions: RankedSuggestion[];
  loadingSuggestions?: boolean;
  isOffline?: boolean;
  onSelectSuggestion: (value: string) => void;
  onDismissSuggestions?: () => void;
  emptyHint?: string;
}

export const AutocompleteField = forwardRef<ComponentRef<typeof TextInput>, AutocompleteFieldProps>(
  function AutocompleteField(
    {
      suggestions,
      loadingSuggestions = false,
      isOffline = false,
      onSelectSuggestion,
      onDismissSuggestions,
      emptyHint,
      onFocus,
      onBlur,
      onChangeText,
      onSubmitEditing,
      value,
      editable = true,
      ...textFieldProps
    },
    ref,
  ) {
    const theme = useTheme();
    const [isOpen, setIsOpen] = useState(false);
    const [isFocused, setIsFocused] = useState(false);
    const isFocusedRef = useRef(false);
    const selectingRef = useRef(false);
    const mountedRef = useRef(true);
    const formContext = useFormContext();
    const isScopeActive = useModalFocusScopeActive();

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    useEffect(() => {
      if (!isScopeActive || !editable) {
        isFocusedRef.current = false;
        selectingRef.current = false;
        setIsFocused(false);
        setIsOpen(false);
        onDismissSuggestions?.();
      }
    }, [isScopeActive, editable, onDismissSuggestions]);

    const handleFocus: TextFieldProps['onFocus'] = (e) => {
      isFocusedRef.current = true;
      selectingRef.current = false;
      setIsFocused(true);
      if (editable && isScopeActive) {
        setIsOpen(true);
      }
      onFocus?.(e);
    };

    const handleBlur: TextFieldProps['onBlur'] = (e) => {
      isFocusedRef.current = false;
      setIsFocused(false);
      if (!selectingRef.current) {
        setIsOpen(false);
        onDismissSuggestions?.();
      }
      onBlur?.(e);
    };

    const handleChangeText: TextFieldProps['onChangeText'] = (text) => {
      if (editable && isFocusedRef.current && isScopeActive && !isOpen) {
        setIsOpen(true);
      }
      onChangeText?.(text);
    };

    const handleSubmitEditing: TextFieldProps['onSubmitEditing'] = (e) => {
      selectingRef.current = false;
      setIsOpen(false);
      onDismissSuggestions?.();
      onSubmitEditing?.(e);
    };

    const handleSelect = (selectedValue: string) => {
      selectingRef.current = false;
      setIsOpen(false);
      onDismissSuggestions?.();
      onSelectSuggestion(selectedValue);
    };

    const trimmedQuery = (value ?? '').trim();
    const canDisplayDropdown = isOpen && isFocused && editable && isScopeActive;
    const showSuggestions = canDisplayDropdown && suggestions.length > 0;
    const showLoading = canDisplayDropdown && suggestions.length === 0 && loadingSuggestions;
    const showEmpty =
      canDisplayDropdown &&
      suggestions.length === 0 &&
      !loadingSuggestions &&
      trimmedQuery.length > 0;

    const hasDropdownVisible = showSuggestions || showLoading || showEmpty;
    const fieldId = textFieldProps.id;

    useEffect(() => {
      if (hasDropdownVisible && fieldId && formContext) {
        formContext.scrollToField(fieldId);
      }
    }, [hasDropdownVisible, suggestions.length, fieldId, formContext]);

    return (
      <View className="relative">
        <TextField
          ref={ref}
          value={value}
          editable={editable}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onChangeText={handleChangeText}
          onSubmitEditing={handleSubmitEditing}
          {...textFieldProps}
        />

        {showSuggestions ? (
          <View
            className="mt-xs max-h-55 bg-surface border border-border-strong rounded-md overflow-hidden shadow-md"
            accessibilityRole="list"
          >
            {suggestions.map((item, idx) => {
              const badgeLabel = item.isCurrentSite
                ? 'This site'
                : item.sources.includes('material') && !item.sources.includes('expense')
                  ? 'Material'
                  : 'Other site';

              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${item.value}`}
                  onPressIn={() => {
                    selectingRef.current = true;
                  }}
                  onPressOut={() => {
                    // If press was cancelled (dragged off) after blur, close cleanly
                    Promise.resolve().then(() => {
                      if (mountedRef.current && selectingRef.current && !isFocusedRef.current) {
                        selectingRef.current = false;
                        setIsOpen(false);
                        onDismissSuggestions?.();
                      }
                    });
                  }}
                  onPress={() => handleSelect(item.value)}
                  className={cn(
                    'flex-row items-center justify-between gap-sm px-md py-smd min-h-11 bg-surface active:bg-selected',
                    idx > 0 && 'border-t border-border-subtle',
                  )}
                >
                  <Text variant="default" className="flex-1 text-foreground" numberOfLines={1}>
                    {item.value}
                  </Text>
                  <View
                    className={cn(
                      'px-sm py-0.5 rounded-sm',
                      item.isCurrentSite ? 'bg-brand-bg' : 'bg-surface-muted',
                    )}
                  >
                    <Text
                      variant="muted"
                      className={cn(
                        'font-semibold',
                        item.isCurrentSite ? 'text-brand' : 'text-muted',
                      )}
                    >
                      {badgeLabel}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {showLoading ? (
          <View className="mt-xs bg-surface border border-border-strong rounded-md overflow-hidden shadow-md">
            <View className="flex-row items-center gap-sm px-md py-smd">
              <ActivityIndicator size="small" color={theme.brand} />
              <Text variant="muted" className="flex-1 text-muted">
                Loading suggestions...
              </Text>
            </View>
          </View>
        ) : null}

        {showEmpty ? (
          <View className="mt-xs bg-surface border border-border-strong rounded-md overflow-hidden shadow-md">
            <View className="flex-row items-center gap-sm px-md py-smd">
              <Text variant="muted" className="flex-1 text-muted" numberOfLines={1}>
                {emptyHint ??
                  (isOffline
                    ? 'No offline match — will save as new'
                    : 'No matching history — will save as new')}
              </Text>
            </View>
          </View>
        ) : null}
      </View>
    );
  },
);
