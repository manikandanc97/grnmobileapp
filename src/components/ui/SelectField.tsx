import React, { useState } from 'react';
import { FlatList, Keyboard, Pressable, View } from 'react-native';
import { ChevronDown, Plus, Trash2 } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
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
  onAddOption,
  onDeleteOption,
  manageLabel,
}: SelectFieldProps) {
  const theme = useTheme();
  const [modalVisible, setModalVisible] = useState(false);

  const selectedOption = options.find((o) => o.value === value);
  const hasError = Boolean(error);

  const handleOpen = () => {
    Keyboard.dismiss();
    setModalVisible(true);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${placeholder}: ${selectedOption?.label ?? 'Not selected'}`}
        accessibilityState={{ expanded: modalVisible }}
        className={cn(
          'flex-row items-center justify-between rounded-input border px-input-px min-h-input-height',
          hasError
            ? 'bg-error-bg border-error'
            : 'bg-surface border-border-strong'
        )}
        onPress={handleOpen}
      >
        <View className="flex-row items-center flex-1 min-w-0">
          {leftIcon ? <View className="mr-sm">{leftIcon}</View> : null}
          <Text
            variant="default"
            className={cn('shrink', selectedOption ? 'text-foreground' : 'text-muted')}
            numberOfLines={1}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </Text>
        </View>
        <ChevronDown size={IconSizes.md} color={theme.textMuted} />
      </Pressable>

      <BottomSheetModal
        visible={modalVisible}
        title={placeholder}
        onClose={() => setModalVisible(false)}
        closeAccessibilityLabel="Close selection"
        maxHeight="75%"
        keyboardAware={false}
      >
        <FlatList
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
                    <Text variant="muted" className="text-foreground-secondary mt-xs">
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
                    <Trash2 size={IconSizes.md} color={theme.error} />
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
            <Plus size={IconSizes.md} color={theme.primary} />
            <Text variant="default" className="text-button text-primary">
              {manageLabel || 'Add New'}
            </Text>
          </Pressable>
        ) : null}
      </BottomSheetModal>
    </>
  );
}
