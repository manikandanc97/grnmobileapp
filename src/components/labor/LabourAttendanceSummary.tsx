import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { Money } from '@/components/ui/Money';
import { formatCurrency } from '@/lib/finance';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';

export interface SummaryBreakdownLine {
  key: string;
  label: string;
  detail: string;
  amount: number;
}

interface LabourAttendanceSummaryProps {
  totalWorkers: number;
  totalWages: number;
  breakdown: SummaryBreakdownLine[];
}

export function LabourAttendanceSummary({
  totalWorkers,
  totalWages,
  breakdown,
}: LabourAttendanceSummaryProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Toggle attendance breakdown"
        onPress={() => breakdown.length > 0 && setExpanded((v) => !v)}
        style={styles.topRow}
      >
        <View style={styles.leftCol}>
          <Text style={styles.label}>Total Labour</Text>
          <Text style={styles.workersVal}>
            {totalWorkers} {totalWorkers === 1 ? 'Person' : 'Persons'}
          </Text>
        </View>

        <View style={styles.rightCol}>
          <Text style={styles.label}>Total Wages</Text>
          <View style={styles.wageRow}>
            <Money amount={totalWages} style={styles.wageVal} />
            {breakdown.length > 0 &&
              (expanded ? (
                <ChevronUp size={16} color={Colors.light.brand} />
              ) : (
                <ChevronDown size={16} color={Colors.light.brand} />
              ))}
          </View>
        </View>
      </Pressable>

      {expanded && breakdown.length > 0 && (
        <View style={styles.breakdownList}>
          {breakdown.map((item) => (
            <View key={item.key} style={styles.breakdownRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.breakdownLabel}>{item.label}</Text>
                <Text style={styles.breakdownDetail}>{item.detail}</Text>
              </View>
              <Text style={styles.breakdownAmount}>{formatCurrency(item.amount)}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.light.brandBg,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 4,
    gap: 8,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  leftCol: {
    gap: 2,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 2,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  workersVal: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  wageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  wageVal: {
    ...Typography.cardTitle,
    fontSize: 17,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  breakdownList: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingTop: 8,
    gap: 6,
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  breakdownLabel: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  breakdownDetail: {
    fontSize: 11,
    color: Colors.light.textSecondary,
  },
  breakdownAmount: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
});
