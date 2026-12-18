import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { Money } from '@/components/ui/Money';
import { Text } from '@/components/primitives/text';
import { IconSizes } from '@/constants/theme';

import type { ReportFormat } from '@/lib/reportExport';

export type WeeklySalaryExportFormat = ReportFormat;

interface WeeklySalaryExportSheetProps {
  visible: boolean;
  siteName: string;
  weekRangeLabel: string;
  workFilterLabel: string;
  totalWages: number;
  advancesDeducted: number;
  salaryToPay: number;
  exporting: boolean;
  onClose: () => void;
  onExport: (format: WeeklySalaryExportFormat) => void;
}

export function WeeklySalaryExportSheet({
  visible,
  siteName,
  weekRangeLabel,
  workFilterLabel,
  totalWages,
  advancesDeducted,
  salaryToPay,
  exporting,
  onClose,
  onExport,
}: WeeklySalaryExportSheetProps) {
  return (
    <BottomSheetModal
      visible={visible}
      title="Export Weekly Salary"
      subtitle={siteName}
      onClose={onClose}
      closeAccessibilityLabel="Close export options"
      dismissible={!exporting}
      dismissOnBackdropPress={!exporting}
      keyboardAware={false}
    >
      <View className="gap-md pb-sm pt-xs">
        <View className="bg-background rounded-md border border-border-subtle p-smd gap-xs">
          <Text className="text-caption font-semibold text-foreground">
            {weekRangeLabel} • {workFilterLabel}
          </Text>
          <View className="flex-row items-center justify-between">
            <Text className="text-caption text-foreground-secondary">Total Wages</Text>
            <Money amount={totalWages} className="text-caption font-semibold text-foreground" />
          </View>
          {advancesDeducted > 0 ? (
            <View className="flex-row items-center justify-between">
              <Text className="text-caption text-foreground-secondary">Advance Given</Text>
              <Money amount={advancesDeducted} className="text-caption font-semibold text-warning" />
            </View>
          ) : null}
          <View className="flex-row items-center justify-between pt-xs border-t border-border-subtle">
            <Text className="text-secondary font-bold text-foreground">Salary to Pay</Text>
            <Money amount={salaryToPay} className="text-secondary font-bold text-brand" />
          </View>
        </View>

        <View className="flex-row gap-sm">
          <Button
            title={exporting ? 'Preparing...' : 'Export PDF'}
            variant="outline"
            disabled={exporting}
            onPress={() => onExport('pdf')}
            icon={<AppIcon name="exportPdf" size={IconSizes.sm} tone="brand" />}
            className="flex-1"
          />
          <Button
            title={exporting ? 'Preparing...' : 'Export Excel'}
            variant="primary"
            disabled={exporting}
            onPress={() => onExport('xlsx')}
            icon={<AppIcon name="exportExcel" size={IconSizes.sm} tone="onPrimary" />}
            className="flex-1"
          />
        </View>
      </View>
    </BottomSheetModal>
  );
}
