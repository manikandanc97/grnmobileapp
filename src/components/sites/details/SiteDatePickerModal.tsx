import React from 'react';
import { Pressable, View } from 'react-native';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import {
  formatDateDisplay,
  getTodayLocalDateStr,
  getYesterdayLocalDateStr,
} from '@/lib/dateUtils';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { ButtonTokens } from '@/constants/theme';

interface SiteDatePickerModalProps {
  visible: boolean;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onClose: () => void;
}

export function SiteDatePickerModal({
  visible,
  selectedDate,
  onSelectDate,
  onClose,
}: SiteDatePickerModalProps) {
  const theme = useTheme();
  const todayStr = getTodayLocalDateStr();
  const yesterdayStr = getYesterdayLocalDateStr();

  return (
    <BottomSheetModal
      visible={visible}
      title="Select Site Date"
      subtitle={formatDateDisplay(selectedDate)}
      onClose={onClose}
      closeAccessibilityLabel="Close date picker"
      maxHeight="85%"
      keyboardAware={false}
    >
      <View className="py-sm">
        <DateTimePicker
          mode="single"
          date={dayjs(selectedDate).toDate()}
          maxDate={dayjs().toDate()}
          styles={datePickerStyles}
          components={{
            IconNext: <ChevronRight size={18} color={theme.text} />,
            IconPrev: <ChevronLeft size={18} color={theme.text} />,
          }}
          onChange={(params: { date?: unknown }) => {
            if (params.date) {
              const chosen = dayjs(params.date as string | number | Date).format('YYYY-MM-DD');
              onSelectDate(chosen > todayStr ? todayStr : chosen);
              onClose();
            }
          }}
        />
      </View>

      <View className="flex-row items-center justify-end gap-sm pt-sm border-t border-border-subtle">
        <Pressable
          className={cn(
            'px-smd py-1.5 rounded-full border',
            selectedDate === todayStr
              ? 'bg-brand-bg border-brand'
              : 'bg-surface-muted border-border',
          )}
          onPress={() => {
            onSelectDate(todayStr);
            onClose();
          }}
        >
          <Text
            variant="muted"
            className={cn(
              'font-semibold',
              selectedDate === todayStr ? 'text-brand font-bold' : 'text-foreground-secondary',
            )}
          >
            Today
          </Text>
        </Pressable>

        <Pressable
          className={cn(
            'px-smd py-1.5 rounded-full border',
            selectedDate === yesterdayStr
              ? 'bg-brand-bg border-brand'
              : 'bg-surface-muted border-border',
          )}
          onPress={() => {
            onSelectDate(yesterdayStr);
            onClose();
          }}
        >
          <Text
            variant="muted"
            className={cn(
              'font-semibold',
              selectedDate === yesterdayStr ? 'text-brand font-bold' : 'text-foreground-secondary',
            )}
          >
            Yesterday
          </Text>
        </Pressable>

        <Button
          title="Cancel"
          variant="ghost"
          size="compact"
          icon={<AppIcon name="close" size={ButtonTokens.compactIconSize} tone="brand" />}
          onPress={onClose}
        />
      </View>
    </BottomSheetModal>
  );
}
