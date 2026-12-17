import React, { useMemo, useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { AppButton } from '@/components/ui/Button';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';

export interface DateFieldProps {
  value?: Date | string | null;
  onChange: (date: Date, formattedDate: string) => void;
  placeholder?: string;
  minDate?: Date;
  maxDate?: Date;
  error?: boolean | string;
  format?: string;
}

export function DateField({
  value,
  onChange,
  placeholder = 'DD/MM/YYYY',
  minDate,
  maxDate,
  error,
  format = 'DD/MM/YYYY',
}: DateFieldProps) {
  const theme = useTheme();
  const [show, setShow] = useState(false);

  const parsedDate = useMemo(() => {
    if (!value) return undefined;
    if (value instanceof Date) return value;
    if (typeof value === 'string') {
      const d = dayjs(value, ['DD/MM/YYYY', 'YYYY-MM-DD', 'DD MMM YYYY']);
      return d.isValid() ? d.toDate() : undefined;
    }
    return undefined;
  }, [value]);

  const displayText = useMemo(() => {
    if (!value) return null;
    if (value instanceof Date) return dayjs(value).format(format);
    if (typeof value === 'string') return value;
    return null;
  }, [value, format]);

  const hasError = Boolean(error);

  const handleOpen = () => {
    Keyboard.dismiss();
    setShow(true);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={displayText ? `Selected date: ${displayText}` : placeholder}
        className={cn(
          'flex-row items-center rounded-input border px-input-px min-h-input-height',
          hasError
            ? 'bg-error-bg border-error'
            : 'bg-surface border-border-strong'
        )}
        onPress={handleOpen}
      >
        <View className="mr-sm">
          <Calendar size={IconSizes.md - 2} color={theme.textSecondary} />
        </View>
        <Text
          variant="default"
          className={cn('flex-1', displayText ? 'text-foreground' : 'text-muted')}
          numberOfLines={1}
        >
          {displayText || placeholder}
        </Text>
      </Pressable>

      <BottomSheetModal
        visible={show}
        title="Select Date"
        onClose={() => setShow(false)}
        closeAccessibilityLabel="Close date picker"
        maxHeight="85%"
        keyboardAware={false}
      >
        <View className="py-sm">
          <DateTimePicker
            mode="single"
            date={parsedDate || new Date()}
            minDate={minDate}
            maxDate={maxDate}
            styles={datePickerStyles}
            components={{
              IconNext: <ChevronRight size={IconSizes.lg} color={theme.text} />,
              IconPrev: <ChevronLeft size={IconSizes.lg} color={theme.text} />,
            }}
            onChange={(params: any) => {
              if (params.date) {
                const selected = dayjs(params.date).toDate();
                const formatted = dayjs(params.date).format(format);
                onChange(selected, formatted);
                setShow(false);
              }
            }}
          />
        </View>

        <View className="pt-sm">
          <AppButton title="Done" onPress={() => setShow(false)} fullWidth />
        </View>
      </BottomSheetModal>
    </>
  );
}
