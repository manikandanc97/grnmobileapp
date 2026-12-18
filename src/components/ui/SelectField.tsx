import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import {
  BottomSheetFlatList,
  BottomSheetModal,
} from '@/components/ui/BottomSheetModal';
import { IconSizes } from '@/constants/theme';
import { inputFocusManager } from '@/lib/inputFocusManager';
import { cn } from '@/lib/utils';

export interface SelectOption {
  label: string;
  value: string;
  sublabel?: string;
}

interface SelectFieldProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  leftIcon?: React.ReactNode;
  error?: boolean | string;
  disabled?: boolean;
  onAddOption?: () => void;
  onDeleteOption?: (value: string) => void;
  manageLabel?: string;
}

export function SelectField({
  value,
  options,
  onChange,
  placeholder = 'Select...',
  leftIcon,
  error,
  disabled = false,
  onAddOption,
  onDeleteOption,
  manageLabel,
}: SelectFieldProps) {
  const [modalVisible, setModalVisible] = useState(false);

  const selectedOption = options.find((o) => o.value === value);
  const hasError = Boolean(error);

  const handleOpen = () => {
    if (disabled) return;
    inputFocusManager.dismissActiveInput();
    setModalVisible(true);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${placeholder}: ${selectedOption?.label ?? 'Not selected'}`}
        accessibilityState={{ expanded: modalVisible, disabled }}
        disabled={disabled}
        className={cn(
          'flex-row items-center justify-between rounded-input border px-input-px min-h-input-height',
          hasError
            ? 'bg-error-bg border-error'
            : 'bg-surface border-border',
          disabled && 'opacity-disabled',
        )}
        onPress={handleOpen}
      >
        <View className="flex-row items-center flex-1 min-w-0">
          {leftIcon ? <View className="mr-sm">{leftIcon}</View> : null}
          <Text
            variant="default"
            className={cn('shrink', selectedOption ? 'text-foreground' : 'text-muted')}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {selectedOption ? selectedOption.label : placeholder}
          </Text>
        </View>
        <View className="shrink-0">
          <AppIcon name="expand" size={IconSizes.md} tone="muted" />
        </View>
      </Pressable>

      <BottomSheetModal
        visible={modalVisible}
        title={placeholder}
        onClose={() => setModalVisible(false)}
        closeAccessibilityLabel="Close selection"
        maxHeight="75%"
        keyboardAware={false}
      >
        <BottomSheetFlatList
          data={options}
          keyExtractor={(item) => item.value}
          renderItem={({ item }) => {
            const isSelected = value === item.value;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: isSelected }}
                className={cn(
                  'flex-row items-center justify-between py-smd px-sm min-h-touch-min rounded-md',
                  isSelected && 'bg-primary-bg'
                )}
                onPress={() => {
                  onChange(item.value);
                  setModalVisible(false);
                }}
              >
                <View className="flex-1 min-w-0">
                  <Text
                    variant="default"
                    className={cn(
                      isSelected ? 'font-bold text-brand' : 'text-foreground'
                    )}
                  >
                    {item.label}
                  </Text>
                  {item.sublabel ? (
                    <Text
                      variant="muted"
                      className="font-normal text-muted mt-xs"
                      numberOfLines={1}
                      ellipsizeMode="tail"
                    >
                      {item.sublabel}
                    </Text>
                  ) : null}
                </View>
                {onDeleteOption ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${item.label}`}
                    hitSlop={8}
                    onPress={() => onDeleteOption(item.value)}
                    className="p-sm min-h-touch-min min-w-touch-min items-center justify-center"
                  >
                    <AppIcon name="delete" size={IconSizes.md} tone="error" />
                  </Pressable>
                ) : null}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <Text variant="default" className="p-lg text-foreground-secondary text-center">
              No options available yet.
            </Text>
          }
          ItemSeparatorComponent={() => <View className="h-px bg-border-subtle" />}
          contentContainerStyle={{ paddingBottom: 16 }}
        />

        {onAddOption ? (
          <Pressable
            className="flex-row items-center justify-center py-md border-t border-border-subtle gap-sm min-h-touch-min active:opacity-pressed"
            onPress={() => {
              setModalVisible(false);
              onAddOption();
            }}
          >
            <AppIcon name="add" size={IconSizes.md} tone="primary" />
            <Text variant="default" className="text-button text-primary">
              {manageLabel || 'Add New'}
            </Text>
          </Pressable>
        ) : null}
      </BottomSheetModal>
    </>
  );
}
