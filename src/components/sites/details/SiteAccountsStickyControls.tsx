import React from 'react';
import { Pressable, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Text } from '@/components/primitives/text';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { SearchBar } from '@/components/ui/SearchBar';
import { cn } from '@/lib/utils';

export type AccountsSubTab = 'all' | 'weekly';

const ACCOUNTS_SUB_TABS = [
  {
    key: 'all' as const,
    label: 'All Entries',
    icon: (active: boolean) => (
      <AppIcon name="segmentAllEntries" size={IconSizes.sm} tone={active ? 'onPrimary' : 'secondary'} />
    ),
  },
  {
    key: 'weekly' as const,
    label: 'Weekly Salary',
    icon: (active: boolean) => (
      <AppIcon name="segmentWeeklySalary" size={IconSizes.sm} tone={active ? 'onPrimary' : 'secondary'} />
    ),
  },
];

interface SiteAccountsStickyControlsProps {
  activeSubTab: AccountsSubTab;
  onSelectSubTab: (next: AccountsSubTab) => void;
}

export function SiteAccountsStickyControls({
  activeSubTab,
  onSelectSubTab,
}: SiteAccountsStickyControlsProps) {
  return (
    <View
      collapsable={false}
      className="bg-background px-screen-x pt-smd pb-smd border-b border-border-subtle"
    >
      <View className="flex-row items-center gap-sm">
        <SegmentedControl
          options={ACCOUNTS_SUB_TABS}
          value={activeSubTab}
          onChange={onSelectSubTab}
          className="flex-1"
        />
        <HelpInfoButton
          helpId="site.accounts_entries_vs_salary"
          accessibilityLabel="Help for All Entries and Weekly Salary"
        />
      </View>
    </View>
  );
}

interface SiteAccountsSearchControlsProps {
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  activeFacetCount: number;
  canExport: boolean;
  onOpenFilters: () => void;
  onOpenExport: () => void;
}

export function SiteAccountsSearchControls({
  searchQuery,
  onSearchQueryChange,
  activeFacetCount,
  canExport,
  onOpenFilters,
  onOpenExport,
}: SiteAccountsSearchControlsProps) {
  return (
    <View className="bg-background px-screen-x pt-smd pb-xs">
      <View className="flex-row items-center gap-sm">
        <SearchBar
          value={searchQuery}
          onChangeText={onSearchQueryChange}
          placeholder="Search Cement, JCB, supplier..."
          className="flex-1 bg-surface"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            activeFacetCount > 0
              ? `Filter accounts, ${activeFacetCount} active`
              : 'Filter accounts'
          }
          onPress={onOpenFilters}
          className={cn(
            'w-12 h-input-height rounded-input border border-border bg-surface items-center justify-center active:opacity-pressed',
            activeFacetCount > 0 && 'border-brand bg-brand-bg',
          )}
        >
          <AppIcon name="filter" size={IconSizes.md} tone="brand" />
          {activeFacetCount > 0 ? (
            <View className="absolute -top-1 -right-1 min-w-5 h-5 rounded-full bg-primary items-center justify-center px-xs">
              <Text className="text-label font-bold text-on-primary">{activeFacetCount}</Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Export site accounts report"
          disabled={!canExport}
          onPress={onOpenExport}
          className={cn(
            'w-12 h-input-height rounded-input border border-border bg-surface items-center justify-center active:opacity-pressed',
            !canExport && 'opacity-disabled',
          )}
        >
          <AppIcon
            name="exportPdf"
            size={IconSizes.md}
            tone={!canExport ? 'muted' : 'brand'}
          />
        </Pressable>
      </View>
    </View>
  );
}
