import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { formatLocalDateStr, parseSafeDate } from '@/lib/dateUtils';
import {
  DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
  type LedgerDateRangeFilter,
  type LedgerTransactionTypeFilter,
  type SiteAccountLedgerFilters,
} from '@/lib/siteAccountsLedger';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { DateField } from '@/components/ui/DateField';
import { AppButton } from '@/components/ui/Button';

interface SiteAccountsFilterSheetProps {
  visible: boolean;
  filters: SiteAccountLedgerFilters;
  onClose: () => void;
  onApply: (next: {
    transactionType: LedgerTransactionTypeFilter;
    dateRange: LedgerDateRangeFilter;
    customStartDate: string | null;
    customEndDate: string | null;
  }) => void;
  onResetAll: () => void;
}

const TRANSACTION_TYPE_OPTIONS: {
  value: LedgerTransactionTypeFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All Transactions' },
  { value: 'expenses', label: 'Expenses' },
  { value: 'payment_in', label: 'Payment In' },
  { value: 'payment_out', label: 'Payment Out' },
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
  const [transactionType, setTransactionType] = useState<LedgerTransactionTypeFilter>(
    filters.transactionType,
  );
  const [dateRange, setDateRange] = useState<LedgerDateRangeFilter>(filters.dateRange);
  const [customStartDate, setCustomStartDate] = useState<string | null>(
    filters.customStartDate,
  );
  const [customEndDate, setCustomEndDate] = useState<string | null>(
    filters.customEndDate,
  );

  const handleApply = () => {
    onApply({
      transactionType,
      dateRange,
      customStartDate: dateRange === 'custom' ? customStartDate : null,
      customEndDate: dateRange === 'custom' ? customEndDate : null,
    });
    onClose();
  };

  const handleReset = () => {
    setTransactionType(DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS.transactionType);
    setDateRange(DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS.dateRange);
    setCustomStartDate(null);
    setCustomEndDate(null);
    onResetAll();
    onClose();
  };

  const startDateObj = customStartDate ? (parseSafeDate(customStartDate) ?? undefined) : undefined;
  const endDateObj = customEndDate ? (parseSafeDate(customEndDate) ?? undefined) : undefined;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.scrollContent}
    >
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>Transaction Type</Text>
        <View style={styles.chipGrid}>
          {TRANSACTION_TYPE_OPTIONS.map((option) => {
            const selected = transactionType === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Filter by ${option.label}`}
                onPress={() => setTransactionType(option.value)}
                style={({ pressed }) => [
                  styles.chip,
                  selected && styles.chipSelected,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionLabel}>Date</Text>
        <View style={styles.chipGrid}>
          {DATE_RANGE_OPTIONS.map((option) => {
            const selected = dateRange === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Filter date: ${option.label}`}
                onPress={() => setDateRange(option.value)}
                style={({ pressed }) => [
                  styles.chip,
                  selected && styles.chipSelected,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {dateRange === 'custom' ? (
        <View style={styles.customDateRow}>
          <View style={styles.dateCol}>
            <Text style={styles.dateFieldLabel}>From</Text>
            <DateField
              value={startDateObj ?? null}
              placeholder="Start date"
              onChange={(date) => setCustomStartDate(formatLocalDateStr(date))}
            />
          </View>
          <View style={styles.dateCol}>
            <Text style={styles.dateFieldLabel}>To</Text>
            <DateField
              value={endDateObj ?? null}
              placeholder="End date"
              onChange={(date) => setCustomEndDate(formatLocalDateStr(date))}
            />
          </View>
        </View>
      ) : null}

      <View style={styles.actionsRow}>
        <AppButton
          title="Reset Filters"
          variant="outline"
          onPress={handleReset}
          style={styles.actionBtn}
          accessibilityLabel="Reset account filters"
        />
        <AppButton
          title="Apply"
          variant="primary"
          onPress={handleApply}
          style={styles.actionBtn}
          accessibilityLabel="Apply account filters"
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.sm,
    gap: Spacing.md,
  },
  section: {
    gap: Spacing.sm,
  },
  sectionLabel: {
    ...Typography.formLabel,
    color: Colors.light.text,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  chip: {
    paddingHorizontal: Spacing.smd,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceMuted,
  },
  chipSelected: {
    backgroundColor: Colors.light.brandBg,
    borderColor: Colors.light.brand,
  },
  chipText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  chipTextSelected: {
    color: Colors.light.brand,
  },
  customDateRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  dateCol: {
    flex: 1,
    gap: 4,
  },
  dateFieldLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  actionBtn: {
    flex: 1,
  },
  pressed: {
    opacity: 0.75,
  },
});
