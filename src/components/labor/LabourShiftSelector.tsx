import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Colors, Radius, Spacing, TouchTargets, Typography } from '@/constants/theme';

export type ShiftOptionValue = '0.5' | '1' | '1.5' | '2';

export const SHIFT_OPTIONS: { value: ShiftOptionValue; label: string }[] = [
  { value: '0.5', label: '0.5 Shift' },
  { value: '1', label: '1 Shift' },
  { value: '1.5', label: '1.5 Shifts' },
  { value: '2', label: '2 Shifts' },
];

interface LabourShiftSelectorProps {
  selectedShift: ShiftOptionValue;
  onSelectShift: (shift: ShiftOptionValue) => void;
  shiftCounts?: Partial<Record<ShiftOptionValue, number>>;
  disabled?: boolean;
}

export function LabourShiftSelector({
  selectedShift,
  onSelectShift,
  shiftCounts,
  disabled = false,
}: LabourShiftSelectorProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.label}>Shift</Text>
      <View style={styles.row}>
        {SHIFT_OPTIONS.map((opt) => {
          const active = opt.value === selectedShift;
          const count = shiftCounts?.[opt.value] ?? 0;
          return (
            <Pressable
              key={opt.value}
              accessibilityRole="button"
              accessibilityLabel={count > 0 ? `${opt.label}, ${count} workers` : opt.label}
              accessibilityState={{ selected: active }}
              disabled={disabled}
              onPress={() => onSelectShift(opt.value)}
              style={({ pressed }) => [
                styles.pill,
                active && styles.pillActive,
                pressed && { opacity: 0.78 },
              ]}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]} numberOfLines={1}>
                {count > 0 ? `${opt.label} (${count})` : opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.sm + 2,
    gap: 6,
  },
  label: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  row: {
    flexDirection: 'row',
    gap: 6,
  },
  pill: {
    flex: 1,
    minHeight: TouchTargets.min,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  pillActive: {
    backgroundColor: Colors.light.brand,
    borderColor: Colors.light.brand,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.light.text,
  },
  pillTextActive: {
    color: Colors.light.onPrimary,
  },
});
