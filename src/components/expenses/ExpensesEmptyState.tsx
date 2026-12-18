import React from 'react';
import { StyleSheet, View } from 'react-native';
import { IndianRupee } from 'lucide-react-native';
import { EmptyState } from '@/components/ui/EmptyState';
import { Colors, Spacing } from '@/constants/theme';
import type { PaymentStatus, ExpenseCategory } from '@/types/dashboard';

export function ExpensesEmptyState({
  searchQuery,
  debouncedSearchQuery,
  selectedPeriod,
  selectedCategory,
  selectedPaymentStatus,
  siteId,
  onResetFilters,
}: {
  searchQuery: string;
  debouncedSearchQuery: string;
  selectedPeriod: string;
  selectedCategory: 'All' | ExpenseCategory;
  selectedPaymentStatus: 'All' | PaymentStatus;
  siteId?: string;
  onResetFilters: () => void;
}) {
  const hasSearch = Boolean(searchQuery.trim() || debouncedSearchQuery.trim());
  const hasFilters =
    selectedPeriod !== 'All Time' ||
    selectedCategory !== 'All' ||
    selectedPaymentStatus !== 'All';
  const isFiltered = hasSearch || hasFilters;

  return (
    <View style={styles.emptyContainer}>
      <EmptyState
        icon={<IndianRupee size={48} color={Colors.light.textMuted} />}
        title={
          hasSearch
            ? 'No matching expenses found'
            : hasFilters
              ? 'No expenses match the selected filters'
              : 'No expenses found'
        }
        description={
          hasSearch
            ? 'Try a different search or reset your filters.'
            : hasFilters
              ? 'Clear filters to view all expenses.'
              : siteId
                ? 'Record an expense for this site.'
                : 'No expenses recorded across your sites yet.'
        }
        actionLabel={isFiltered ? 'Reset Filters' : undefined}
        onAction={isFiltered ? onResetFilters : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  emptyContainer: {
    paddingVertical: Spacing['2xl'],
  },
});
