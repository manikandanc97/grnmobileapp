import React from 'react';
import { View, Text, Pressable, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon } from 'lucide-react-native';
import { getTodayLocalDateStr, formatDateHuman } from '@/lib/dateUtils';
import { Radius, Spacing, TouchTargets, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface DateSelectorBarProps {
  selectedDate: string;
  onChangeDate: (days: number) => void;
  onOpenDatePicker: () => void;
  maxDate?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Shared daily date navigation bar with previous/next controls and calendar picker trigger.
 */
export function DateSelectorBar({
  selectedDate,
  onChangeDate,
  onOpenDatePicker,
  maxDate,
  style,
}: DateSelectorBarProps) {
  const theme = useTheme();
  const todayStr = getTodayLocalDateStr();
  const upperBound = maxDate ?? todayStr;
  const isNextDisabled = selectedDate >= upperBound;

  return (
    <View
      style={[
        styles.dateRow,
        { backgroundColor: theme.surface, borderColor: theme.border },
        style,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Previous day"
        onPress={() => onChangeDate(-1)}
        style={({ pressed }) => [styles.dateArrow, pressed && styles.pressed]}
      >
        <ChevronLeft size={18} color={theme.brand} strokeWidth={2} />
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Select date"
        onPress={onOpenDatePicker}
        style={({ pressed }) => [styles.dateCenter, pressed && styles.pressed]}
      >
        <CalendarIcon size={16} color={theme.brand} strokeWidth={2} />
        <Text style={[styles.dateText, { color: theme.text }]} numberOfLines={1}>
          {selectedDate === todayStr
            ? `Today • ${formatDateHuman(selectedDate)}`
            : formatDateHuman(selectedDate)}
        </Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Next day"
        disabled={isNextDisabled}
        onPress={() => onChangeDate(1)}
        style={({ pressed }) => [
          styles.dateArrow,
          isNextDisabled && styles.dateArrowDisabled,
          pressed && !isNextDisabled && styles.pressed,
        ]}
      >
        <ChevronRight
          size={18}
          color={isNextDisabled ? theme.textMuted : theme.brand}
          strokeWidth={2}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    minHeight: TouchTargets.min,
    paddingHorizontal: Spacing.xs,
  },
  dateArrow: {
    width: TouchTargets.min - 4,
    height: TouchTargets.min - 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.sm,
  },
  dateArrowDisabled: {
    opacity: 0.35,
  },
  dateCenter: {
    flex: 1,
    minHeight: TouchTargets.min - 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs + 2,
    paddingHorizontal: Spacing.xs,
  },
  dateText: {
    ...Typography.secondary,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.72,
  },
});
