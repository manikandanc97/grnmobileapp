import React, { ComponentRef, forwardRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { TextField, type TextFieldProps } from '@/components/ui/TextField';
import { useFormContext } from '@/components/ui/KeyboardAwareForm';
import type { RankedSuggestion } from '@/lib/expenseSuggestions';

export interface AutocompleteFieldProps extends TextFieldProps {
  suggestions: RankedSuggestion[];
  loadingSuggestions?: boolean;
  isOffline?: boolean;
  onSelectSuggestion: (value: string) => void;
  emptyHint?: string;
}

export const AutocompleteField = forwardRef<ComponentRef<typeof TextInput>, AutocompleteFieldProps>(
  function AutocompleteField(
    {
      suggestions,
      loadingSuggestions = false,
      isOffline = false,
      onSelectSuggestion,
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
    const [isOpen, setIsOpen] = useState(false);
    const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const selectingRef = useRef(false);
    const formContext = useFormContext();

    useEffect(() => {
      return () => {
        if (blurTimerRef.current) {
          clearTimeout(blurTimerRef.current);
        }
      };
    }, []);

    const cancelPendingBlur = () => {
      if (blurTimerRef.current) {
        clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
    };

    const handleFocus: TextFieldProps['onFocus'] = (e) => {
      cancelPendingBlur();
      if (editable) {
        setIsOpen(true);
      }
      onFocus?.(e);
    };

    const handleBlur: TextFieldProps['onBlur'] = (e) => {
      cancelPendingBlur();
      blurTimerRef.current = setTimeout(() => {
        if (!selectingRef.current) {
          setIsOpen(false);
        }
        selectingRef.current = false;
      }, 220);
      onBlur?.(e);
    };

    const handleChangeText: TextFieldProps['onChangeText'] = (text) => {
      if (editable && !isOpen) {
        setIsOpen(true);
      }
      onChangeText?.(text);
    };

    const handleSubmitEditing: TextFieldProps['onSubmitEditing'] = (e) => {
      cancelPendingBlur();
      setIsOpen(false);
      onSubmitEditing?.(e);
    };

    const handleSelect = (selectedValue: string) => {
      cancelPendingBlur();
      selectingRef.current = false;
      setIsOpen(false);
      onSelectSuggestion(selectedValue);
    };

    const trimmedQuery = (value ?? '').trim();
    const showSuggestions = isOpen && editable && suggestions.length > 0;
    const showLoading = isOpen && editable && suggestions.length === 0 && loadingSuggestions;
    const showEmpty =
      isOpen &&
      editable &&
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
      <View style={styles.wrapper}>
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

        {showSuggestions && (
          <View style={styles.dropdown} accessibilityRole="list">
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
                    cancelPendingBlur();
                  }}
                  onPress={() => handleSelect(item.value)}
                  style={({ pressed }) => [
                    styles.row,
                    idx > 0 && styles.rowBorder,
                    pressed && styles.rowPressed,
                  ]}
                >
                  <Text style={styles.rowText} numberOfLines={1}>
                    {item.value}
                  </Text>
                  <View
                    style={[
                      styles.badge,
                      item.isCurrentSite ? styles.badgeCurrent : styles.badgeMuted,
                    ]}
                  >
                    <Text
                      style={[
                        styles.badgeText,
                        item.isCurrentSite ? styles.badgeTextCurrent : styles.badgeTextMuted,
                      ]}
                    >
                      {badgeLabel}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}

        {showLoading && (
          <View style={styles.dropdown}>
            <View style={styles.statusRow}>
              <ActivityIndicator size="small" color={Colors.light.brand} />
              <Text style={styles.statusText}>Loading suggestions...</Text>
            </View>
          </View>
        )}

        {showEmpty && (
          <View style={styles.dropdown}>
            <View style={styles.statusRow}>
              <Text style={styles.statusText} numberOfLines={1}>
                {emptyHint ??
                  (isOffline
                    ? 'No offline match — will save as new'
                    : 'No matching history — will save as new')}
              </Text>
            </View>
          </View>
        )}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  wrapper: {
    position: 'relative',
  },
  dropdown: {
    marginTop: Spacing.xs,
    maxHeight: 220,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: Radius.md,
    overflow: 'hidden',
    elevation: 3,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.smd,
    minHeight: 44,
    backgroundColor: Colors.light.surface,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  rowPressed: {
    backgroundColor: Colors.light.selectedBg,
  },
  rowText: {
    flex: 1,
    ...Typography.body,
    color: Colors.light.text,
  },
  badge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  badgeCurrent: {
    backgroundColor: Colors.light.brandBg,
  },
  badgeMuted: {
    backgroundColor: Colors.light.surfaceMuted,
  },
  badgeText: {
    ...Typography.caption,
    fontWeight: '600',
  },
  badgeTextCurrent: {
    color: Colors.light.brand,
  },
  badgeTextMuted: {
    color: Colors.light.textMuted,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.smd,
  },
  statusText: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    flex: 1,
  },
});
