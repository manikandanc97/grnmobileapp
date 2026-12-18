import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  BottomSheetModal,
  BottomSheetScrollView,
} from '@/components/ui/BottomSheetModal';
import { AppButton } from '@/components/ui/Button';
import { DateField } from '@/components/ui/DateField';
import { IconSizes, Spacing } from '@/constants/theme';
import { formatLocalDateStr, parseSafeDate } from '@/lib/dateUtils';
import {
  DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
  type LedgerDateRangeFilter,
  type LedgerExpenseTypeFilter,
  type SiteAccountLedgerFilters,
} from '@/lib/siteAccountsLedger';
import { cn } from '@/lib/utils';

interface SiteAccountsFilterSheetProps {
  visible: boolean;
  filters: SiteAccountLedgerFilters;
  onClose: () => void;
  onApply: (next: {
    transactionType: LedgerExpenseTypeFilter;
    dateRange: LedgerDateRangeFilter;
    customStartDate: string | null;
    customEndDate: string | null;
  }) => void;
  onResetAll: () => void;
}

const EXPENSE_TYPE_OPTIONS: {
  value: LedgerExpenseTypeFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All Expenses' },
  { value: 'labour', label: 'Labour' },
  { value: 'other', label: 'Other Expenses' },
];

const DATE_RANGE_OPTIONS: {
  value: LedgerDateRangeFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All Dates' },
  { value: 'today', label: 'Today' },
  { value: 'this_week', label: 'This Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'custom', label: 'Custom Date Range' },
];

export function SiteAccountsFilterSheet({
  visible,
  filters,
  onClose,
  onApply,
  onResetAll,
}: SiteAccountsFilterSheetProps) {
  return (
    <BottomSheetModal
      visible={visible}
      title="Filter Accounts"
      onClose={onClose}
      closeAccessibilityLabel="Close account filters"
    >
      {visible ? (
        <FilterSheetContent
          filters={filters}
          onClose={onClose}
          onApply={onApply}
          onResetAll={onResetAll}
        />
      ) : null}
    </BottomSheetModal>
  );
}

function FilterSheetContent({
  filters,
  onClose,
  onApply,
  onResetAll,
}: Omit<SiteAccountsFilterSheetProps, 'visible'>) {
  const [expenseType, setExpenseType] = useState<LedgerExpenseTypeFilter>(
    filters.transactionType
  );
  const [dateRange, setDateRange] = useState<LedgerDateRangeFilter>(filters.dateRange);
  const [customStartDate, setCustomStartDate] = useState<string | null>(
    filters.customStartDate
  );
  const [customEndDate, setCustomEndDate] = useState<string | null>(
    filters.customEndDate
  );

  const handleApply = () => {
    onApply({
      transactionType: expenseType,
      dateRange,
      customStartDate: dateRange === 'custom' ? customStartDate : null,
      customEndDate: dateRange === 'custom' ? customEndDate : null,
    });
    onClose();
  };

  const handleReset = () => {
    setExpenseType(DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS.transactionType);
    setDateRange(DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS.dateRange);
    setCustomStartDate(null);
    setCustomEndDate(null);
    onResetAll();
    onClose();
  };

  const startDateObj = customStartDate ? (parseSafeDate(customStartDate) ?? undefined) : undefined;
  const endDateObj = customEndDate ? (parseSafeDate(customEndDate) ?? undefined) : undefined;

  return (
    <BottomSheetScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        paddingTop: Spacing.xs,
        paddingBottom: Spacing.sm,
        gap: Spacing.md,
      }}
    >
      <View className="gap-sm">
        <Text variant="default" className="text-form-label text-heading">
          Expense Type
        </Text>
        <View className="flex-row flex-wrap gap-sm">
          {EXPENSE_TYPE_OPTIONS.map((option) => {
            const selected = expenseType === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Filter by ${option.label}`}
                onPress={() => setExpenseType(option.value)}
                className={cn(
                  'px-smd py-sm rounded-full border active:opacity-pressed',
                  selected
                    ? 'bg-brand-bg border-brand'
                    : 'bg-surface-muted border-border'
                )}
              >
                <Text
                  variant="muted"
                  className={cn(
                    'font-semibold',
                    selected ? 'text-brand' : 'text-foreground-secondary'
                  )}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View className="gap-sm">
        <Text variant="default" className="text-form-label text-heading">
          Date
        </Text>
        <View className="flex-row flex-wrap gap-sm">
          {DATE_RANGE_OPTIONS.map((option) => {
            const selected = dateRange === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Filter date: ${option.label}`}
                onPress={() => setDateRange(option.value)}
                className={cn(
                  'px-smd py-sm rounded-full border active:opacity-pressed',
                  selected
                    ? 'bg-brand-bg border-brand'
                    : 'bg-surface-muted border-border'
                )}
              >
                <Text
                  variant="muted"
                  className={cn(
                    'font-semibold',
                    selected ? 'text-brand' : 'text-foreground-secondary'
                  )}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {dateRange === 'custom' ? (
        <View className="flex-row gap-sm">
          <View className="flex-1 gap-xs">
            <Text variant="muted" className="text-foreground-secondary font-semibold">
              From
            </Text>
            <DateField
              value={startDateObj ?? null}
              placeholder="Start date"
              onChange={(date) => setCustomStartDate(formatLocalDateStr(date))}
            />
          </View>
          <View className="flex-1 gap-xs">
            <Text variant="muted" className="text-foreground-secondary font-semibold">
              To
            </Text>
            <DateField
              value={endDateObj ?? null}
              placeholder="End date"
              onChange={(date) => setCustomEndDate(formatLocalDateStr(date))}
            />
          </View>
        </View>
      ) : null}

      <View className="flex-row gap-sm mt-xs">
        <AppButton
          title="Reset Filters"
          variant="outline"
          onPress={handleReset}
          icon={<AppIcon name="reset" size={IconSizes.sm} tone="brand" />}
          className="flex-1"
          accessibilityLabel="Reset account filters"
        />
        <AppButton
          title="Apply"
          variant="primary"
          onPress={handleApply}
          icon={<AppIcon name="confirm" size={IconSizes.sm} tone="onPrimary" />}
          className="flex-1"
          accessibilityLabel="Apply account filters"
        />
      </View>
    </BottomSheetScrollView>
  );
}
