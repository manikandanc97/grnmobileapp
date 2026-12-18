import React from 'react';
import { View } from 'react-native';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

interface LabourDatePickerModalProps {
  visible: boolean;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onClose: () => void;
}

export function LabourDatePickerModal({
  visible,
  selectedDate,
  onSelectDate,
  onClose,
}: LabourDatePickerModalProps) {
  const theme = useTheme();

  return (
    <BottomSheetModal
      visible={visible}
      title="Select Date"
      onClose={onClose}
      closeAccessibilityLabel="Close date picker"
      maxHeight="85%"
      keyboardAware={false}
    >
      <View className="py-sm">
        <DateTimePicker
          mode="single"
          date={dayjs(selectedDate).toDate()}
          maxDate={new Date()}
          onChange={(params) => {
            if (params.date) {
              onSelectDate(dayjs(params.date).format('YYYY-MM-DD'));
              onClose();
            }
          }}
          styles={datePickerStyles}
          components={{
            IconNext: <ChevronRight size={IconSizes.lg} color={theme.text} />,
            IconPrev: <ChevronLeft size={IconSizes.lg} color={theme.text} />,
          }}
        />
      </View>
      <View className="pt-sm">
        <Button
          title="Close"
          variant="outline"
          onPress={onClose}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
          fullWidth
        />
      </View>
    </BottomSheetModal>
  );
}
