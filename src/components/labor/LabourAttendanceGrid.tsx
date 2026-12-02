import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { LabourAttendanceCard } from './LabourAttendanceCard';
import { Spacing } from '@/constants/theme';

export interface LabourGridItem {
  key: string;
  label: string;
  count: number;
  rate: number;
}

interface LabourAttendanceGridProps {
  items: LabourGridItem[];
  shiftLabel: string;
  disabled?: boolean;
  onChangeCount: (roleKey: string, nextCount: number) => void;
  onPressRate: (roleKey: string) => void;
}

export function LabourAttendanceGrid({
  items,
  shiftLabel,
  disabled = false,
  onChangeCount,
  onPressRate,
}: LabourAttendanceGridProps) {
  const { width, fontScale } = useWindowDimensions();
  // 3-column single row on standard mobile screens; 2-column fallback only on ultra-narrow or huge fontScale
  const isVeryNarrow = width < 330 || fontScale > 1.35;
  const cols = isVeryNarrow ? 2 : items.length >= 3 ? 3 : items.length || 1;

  const rows: LabourGridItem[][] = [];
  for (let i = 0; i < items.length; i += cols) {
    rows.push(items.slice(i, i + cols));
  }

  return (
    <View style={styles.grid}>
      {rows.map((row, rIdx) => (
        <View key={rIdx} style={styles.row}>
          {row.map((item) => (
            <View key={item.key} style={styles.cell}>
              <LabourAttendanceCard
                roleKey={item.key}
                label={item.label}
                count={item.count}
                shiftLabel={shiftLabel}
                rate={item.rate}
                disabled={disabled}
                compact={cols === 3}
                onChangeCount={(next) => onChangeCount(item.key, next)}
                onPressRate={() => onPressRate(item.key)}
              />
            </View>
          ))}
          {cols > 1 && row.length < cols &&
            Array.from({ length: cols - row.length }).map((_, idx) => (
              <View key={`empty-${idx}`} style={styles.cell} />
            ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    gap: Spacing.sm,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.sm,
    alignItems: 'stretch',
  },
  cell: {
    flex: 1,
  },
});
