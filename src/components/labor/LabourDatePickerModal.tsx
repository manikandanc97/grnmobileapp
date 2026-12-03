import React from 'react';
import { View, StyleSheet, Modal } from 'react-native';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { Button } from '@/components/ui/Button';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { Colors, Spacing, Radius } from '@/constants/theme';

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
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.datePickerCard}>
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
          />
          <Button title="Close" variant="outline" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  datePickerCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.xl,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
});
