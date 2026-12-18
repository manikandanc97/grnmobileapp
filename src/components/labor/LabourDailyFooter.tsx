import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Money } from '@/components/ui/Money';
import { Button } from '@/components/ui/Button';
import { Colors, IconSizes, Spacing, Typography } from '@/constants/theme';

interface LabourDailyFooterProps {
  totalAllWorkers: number;
  totalAllCost: number;
  saving: boolean;
  disabled: boolean;
  onReset: () => void;
  onSave: () => void;
}

export function LabourDailyFooter({
  totalAllWorkers,
  totalAllCost,
  saving,
  disabled,
  onReset,
  onSave,
}: LabourDailyFooterProps) {
  return (
    <View style={styles.footer}>
      <View style={styles.footerSummary}>
        <View>
          <Text style={styles.footerLabel}>Total Workers</Text>
          <Text style={styles.footerValue}>{totalAllWorkers} Persons</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.footerLabel}>Total Daily Wages</Text>
          <Money amount={totalAllCost} style={styles.footerCost} />
        </View>
      </View>
      <View style={styles.footerActions}>
        <Button
          title="Reset"
          variant="outline"
          onPress={onReset}
          icon={<AppIcon name="reset" size={IconSizes.sm} tone="brand" />}
          style={styles.resetBtn}
          disabled={saving}
        />
        <Button
          title={saving ? 'Saving...' : 'Save Attendance'}
          onPress={onSave}
          loading={saving}
          icon={<AppIcon name="save" size={IconSizes.sm} tone="onPrimary" />}
          style={styles.saveBtn}
          disabled={saving || disabled}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    backgroundColor: Colors.light.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    gap: 10,
  },
  footerSummary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  footerValue: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  footerCost: {
    ...Typography.sectionTitle,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  footerActions: {
    flexDirection: 'row',
    gap: 10,
  },
  resetBtn: {
    flex: 1,
  },
  saveBtn: {
    flex: 2,
  },
});
