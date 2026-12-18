import React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { EmptyState } from '@/components/ui/EmptyState';
import { getSiteStatusStyle } from '@/lib/siteStatus';
import { cn } from '@/lib/utils';
import { IconSizes } from '@/constants/theme';
import {
  SITE_FILTER_OPTIONS,
  type SiteFilterOption,
} from '@/hooks/sites/useSitesListScreen';

export function SitesFilterModal({
  visible,
  activeFilter,
  onSelectFilter,
  onClose,
}: {
  visible: boolean;
  activeFilter: SiteFilterOption;
  onSelectFilter: (option: SiteFilterOption) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheetModal
      visible={visible}
      title="Filter Sites"
      onClose={onClose}
      closeAccessibilityLabel="Close filter selector"
    >
      {SITE_FILTER_OPTIONS.map((opt) => {
        const active = opt === activeFilter;
        const statusStyle = opt === 'All' ? null : getSiteStatusStyle(opt);

        return (
          <Pressable
            key={opt}
            accessibilityRole="button"
            onPress={() => {
              onSelectFilter(opt);
              onClose();
            }}
            className={cn(
              'flex-row items-center justify-between min-h-touch-min py-smd px-smd rounded-md mb-xs active:opacity-75',
              active && (statusStyle ? statusStyle.containerClass : 'bg-brand-bg'),
            )}
          >
            <View className="flex-row items-center gap-sm">
              {statusStyle ? (
                <View className={cn('h-2.5 w-2.5 rounded-full', statusStyle.dotClass)} />
              ) : null}
              <Text
                className={cn(
                  'text-card-title text-foreground',
                  active && (statusStyle ? statusStyle.textClass : 'text-brand font-bold'),
                )}
              >
                {opt}
              </Text>
            </View>
            {active && <AppIcon name="check" size={IconSizes.md} tone="brand" />}
          </Pressable>
        );
      })}
    </BottomSheetModal>
  );
}

export function SitesEmptyState({
  searchQuery,
  debouncedSearchQuery,
  activeFilter,
  onClearSearch,
  onClearFilter,
}: {
  searchQuery: string;
  debouncedSearchQuery: string;
  activeFilter: SiteFilterOption;
  onClearSearch: () => void;
  onClearFilter: () => void;
}) {
  const hasSearch = Boolean(searchQuery.trim() || debouncedSearchQuery.trim());
  const hasFilter = activeFilter !== 'All';
  const isFiltered = hasSearch || hasFilter;

  let title = 'No sites added yet';
  let description = 'Add your first project.';
  let actionLabel: string | undefined;
  let onAction: (() => void) | undefined;

  if (hasSearch && hasFilter) {
    title = 'No matching sites found';
    description = 'Try a different search or clear the selected filters.';
    actionLabel = 'Clear filters';
    onAction = () => {
      onClearSearch();
      onClearFilter();
    };
  } else if (hasSearch) {
    title = 'No matching sites found';
    description = 'Try a different search.';
    actionLabel = 'Clear search';
    onAction = onClearSearch;
  } else if (hasFilter) {
    title = 'No sites match the selected filters';
    description = 'Clear filters to view all sites.';
    actionLabel = 'Clear filters';
    onAction = onClearFilter;
  }

  return (
    <EmptyState
      title={title}
      description={description}
      actionLabel={isFiltered ? actionLabel : undefined}
      onAction={isFiltered ? onAction : undefined}
    />
  );
}
