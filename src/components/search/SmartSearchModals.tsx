import React from 'react';
import { Pressable, View } from 'react-native';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { IconSizes } from '@/constants/theme';
import { formatCurrency } from '@/lib/finance';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import type { SmartSearchEntry } from '@/lib/smartSearch';
import { cn } from '@/lib/utils';
import { PERIOD_OPTIONS } from '@/hooks/useSmartSearchData';

type ReportPeriod = (typeof PERIOD_OPTIONS)[number]['key'];

export function toSmartSearchLedgerItem(selectedEntry: SmartSearchEntry | null): UnifiedLedgerItem | null {
  if (!selectedEntry) return null;
  return {
    id: selectedEntry.id,
    source: selectedEntry.id.startsWith('site_labor_daily:')
      ? 'site_labor_daily'
      : selectedEntry.id.startsWith('materials:')
        ? 'materials'
        : 'expenses',
    sourceId: selectedEntry.id.includes(':')
      ? selectedEntry.id.slice(selectedEntry.id.indexOf(':') + 1)
      : selectedEntry.id,
    siteId: selectedEntry.siteId,
    ownerId: selectedEntry.ownerId,
    date: selectedEntry.date,
    description: selectedEntry.description,
    entryKind: selectedEntry.entryKind,
    entryMode:
      selectedEntry.quantity !== null && selectedEntry.rate !== null
        ? 'quantity_rate'
        : 'lump_sum',
    quantity: selectedEntry.quantity,
    unit: selectedEntry.unit,
    rate: selectedEntry.rate,
    amount: selectedEntry.amount,
    supplierName: selectedEntry.sellerName,
    category: null,
    cashImpact: 'none',
    cashAmount: 0,
    costImpact: selectedEntry.amount,
    isHistoricalLegacy:
      selectedEntry.id.startsWith('materials:') ||
      selectedEntry.id.startsWith('site_labor_daily:'),
    deduplicatedReason: null,
  };
}

interface SmartSearchModalsProps {
  exportModalVisible: boolean;
  onCloseExportModal: () => void;
  exporting: boolean;
  matchingCount: number;
  totalAmount: number;
  onExport: (format: 'pdf' | 'xlsx') => void;
  pickingDateFor: 'start' | 'end' | null;
  onCloseDatePicker: () => void;
  customStart: string;
  customEnd: string;
  onSelectCustomStart: (date: string) => void;
  onSelectCustomEnd: (date: string) => void;
  periodModalVisible: boolean;
  onClosePeriodModal: () => void;
  period: ReportPeriod;
  onSelectPeriod: (period: ReportPeriod) => void;
}

export function SmartSearchModals({
  exportModalVisible,
  onCloseExportModal,
  exporting,
  matchingCount,
  totalAmount,
  onExport,
  pickingDateFor,
  onCloseDatePicker,
  customStart,
  customEnd,
  onSelectCustomStart,
  onSelectCustomEnd,
  periodModalVisible,
  onClosePeriodModal,
  period,
  onSelectPeriod,
}: SmartSearchModalsProps) {
  return (
    <>
      <BottomSheetModal
        visible={exportModalVisible}
        title="Export Report"
        onClose={onCloseExportModal}
        closeAccessibilityLabel="Close export options"
        dismissible={!exporting}
        dismissOnBackdropPress={!exporting}
      >
        <View className="gap-md pb-sm">
          <Text className="text-secondary text-foreground-secondary">
            {matchingCount} {matchingCount === 1 ? 'entry' : 'entries'} • Total:{' '}
            {formatCurrency(totalAmount)}
          </Text>
          <Text variant="muted" className="text-center text-foreground-secondary -mt-xs">
            Includes only records matching your active search and filters.
          </Text>
          <View className="flex-row gap-sm">
            <Button
              title={exporting ? 'Preparing...' : 'Export PDF'}
              variant="outline"
              onPress={() => onExport('pdf')}
              disabled={exporting}
              icon={<AppIcon name="exportPdf" size={IconSizes.sm} tone="brand" />}
              className="flex-1"
            />
            <Button
              title={exporting ? 'Preparing...' : 'Export Excel'}
              onPress={() => onExport('xlsx')}
              disabled={exporting}
              icon={<AppIcon name="exportExcel" size={IconSizes.sm} tone="onPrimary" />}
              className="flex-1"
            />
          </View>
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={Boolean(pickingDateFor)}
        title={pickingDateFor === 'start' ? 'Select Start Date' : 'Select End Date'}
        onClose={onCloseDatePicker}
        closeAccessibilityLabel="Close date picker"
        maxHeight="85%"
        keyboardAware={false}
      >
        <View className="py-sm">
          <DateTimePicker
            mode="single"
            date={dayjs(pickingDateFor === 'start' ? customStart : customEnd).toDate()}
            onChange={(p) => {
              if (p.date) {
                const formatted = dayjs(p.date).format('YYYY-MM-DD');
                if (pickingDateFor === 'start') onSelectCustomStart(formatted);
                else onSelectCustomEnd(formatted);
                onCloseDatePicker();
              }
            }}
            styles={datePickerStyles}
          />
        </View>
        <View className="pt-sm">
          <Button
            title="Done"
            onPress={onCloseDatePicker}
            icon={<AppIcon name="confirm" size={IconSizes.sm} tone="onPrimary" />}
            fullWidth
          />
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={periodModalVisible}
        title="Select Period"
        onClose={onClosePeriodModal}
        closeAccessibilityLabel="Close period selector"
      >
        {PERIOD_OPTIONS.map((opt) => {
          const active = opt.key === period;
          return (
            <Pressable
              key={opt.key}
              accessibilityRole="button"
              onPress={() => {
                onSelectPeriod(opt.key);
                onClosePeriodModal();
              }}
              className={cn(
                'flex-row items-center justify-between min-h-touch-min py-smd px-smd rounded-md mb-xs active:opacity-75',
                active && 'bg-brand-bg',
              )}
            >
              <Text
                className={cn(
                  'text-card-title text-foreground',
                  active && 'text-brand font-bold',
                )}
              >
                {opt.label}
              </Text>
              {active && <AppIcon name="check" size={IconSizes.md} tone="brand" />}
            </Pressable>
          );
        })}
      </BottomSheetModal>
    </>
  );
}
