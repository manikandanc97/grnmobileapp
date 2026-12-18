import React from 'react';
import { Pressable, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Text } from '@/components/primitives/text';
import { Money } from '@/components/ui/Money';
import type { FilteredLedgerSummary } from '@/lib/siteAccountsLedger';

interface SiteAccountsFilteredSummaryProps {
  filteredSummary: FilteredLedgerSummary;
  activeFilterChips: readonly string[];
  onResetFilters: () => void;
}

export function SiteAccountsFilteredSummary({
  filteredSummary,
  activeFilterChips,
  onResetFilters,
}: SiteAccountsFilteredSummaryProps) {
  return (
    <View className="px-screen-x mt-smd">
      <View className="bg-brand-bg border border-border-strong rounded-card px-md py-smd gap-xs">
        <View className="flex-row items-center justify-between gap-sm">
          <View className="flex-row items-center gap-xs flex-1">
            <Text className="text-caption font-bold text-brand">Filtered Results</Text>
            <View className="bg-surface rounded-full px-sm py-0.5 border border-border">
              <Text className="text-label text-foreground">
                {filteredSummary.matchingCount}{' '}
                {filteredSummary.matchingCount === 1 ? 'match' : 'matches'}
              </Text>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset Filters"
            onPress={onResetFilters}
            className="flex-row items-center gap-xs px-sm py-xs rounded-full bg-surface border border-border active:opacity-pressed"
          >
            <AppIcon name="reset" size={IconSizes.xs} tone="brand" />
            <Text className="text-label font-bold text-brand">Reset Filters</Text>
          </Pressable>
        </View>

        {activeFilterChips.length > 0 ? (
          <Text className="text-label font-medium text-foreground-secondary" numberOfLines={1}>
            {activeFilterChips.join(' · ')}
          </Text>
        ) : null}

        <View className="flex-row items-center justify-between bg-surface rounded-md border border-border py-xs px-sm mt-0.5">
          <Text className="text-caption font-semibold text-foreground-secondary">
            Filtered Total
          </Text>
          <Money
            amount={filteredSummary.expensesTotal}
            className="text-caption font-bold text-foreground"
          />
        </View>

        {filteredSummary.quantityTotalsByUnit.length > 0 ? (
          <View className="flex-row items-center flex-wrap gap-xs mt-0.5">
            <Text className="text-label text-foreground-secondary">Quantities:</Text>
            <View className="flex-row flex-wrap gap-xs">
              {filteredSummary.quantityTotalsByUnit.map((q) => (
                <View
                  key={q.unit.toLowerCase()}
                  className="bg-surface rounded-full border border-border px-sm py-0.5"
                >
                  <Text className="text-label text-foreground">
                    {q.totalQuantity} {q.unit}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}
