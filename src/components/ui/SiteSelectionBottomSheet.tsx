import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  BottomSheetFlatList,
  BottomSheetModal,
} from '@/components/ui/BottomSheetModal';
import { EmptyState } from '@/components/ui/EmptyState';
import { SearchBar } from '@/components/ui/SearchBar';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Text } from '@/components/primitives/text';
import { IconSizes } from '@/constants/theme';
import type { SiteItem } from '@/types/dashboard';

export interface SiteSelectionBottomSheetProps {
  visible: boolean;
  title?: string;
  subtitle?: string;
  sites: SiteItem[];
  onSelectSite: (site: SiteItem) => void;
  onClose: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  testID?: string;
}

export function SiteSelectionBottomSheet(props: SiteSelectionBottomSheetProps) {
  if (!props.visible) return null;
  return <SiteSelectionBottomSheetContent {...props} />;
}

function SiteSelectionBottomSheetContent({
  visible,
  title = 'Select Site',
  subtitle,
  sites,
  onSelectSite,
  onClose,
  emptyTitle = 'No eligible sites',
  emptyDescription = 'Create or reopen an active site to record entries.',
  testID = 'site-selection-sheet',
}: SiteSelectionBottomSheetProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredSites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter(
      (site) =>
        site.name.toLowerCase().includes(q) ||
        (site.location ?? '').toLowerCase().includes(q),
    );
  }, [sites, searchQuery]);

  const isSearching = searchQuery.trim().length > 0;

  return (
    <BottomSheetModal
      visible={visible}
      title={title}
      titleIcon={<AppIcon name="site" size={IconSizes.md} tone="brand" />}
      subtitle={subtitle}
      onClose={onClose}
      closeAccessibilityLabel="Close site selection"
      maxHeight="75%"
      keyboardAware={false}
      testID={testID}
    >
      {sites.length > 0 ? (
        <View className="mb-sm">
          <SearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search sites by name or location..."
          />
        </View>
      ) : null}

      <BottomSheetFlatList
        data={filteredSites}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Select ${item.name}${item.location ? `, ${item.location}` : ''}`}
            testID={`site-option-${item.id}`}
            onPress={() => onSelectSite(item)}
            className="flex-row items-center justify-between min-h-touch-min py-smd px-smd rounded-md border border-border-subtle bg-surface mb-xs gap-sm active:bg-surface-muted active:opacity-80"
          >
            <View className="w-9 h-9 rounded-sm bg-brand-bg items-center justify-center shrink-0">
              <AppIcon name="site" size={IconSizes.sm} tone="brand" />
            </View>
            <View className="flex-1 min-w-0">
              <Text
                className="text-card-title text-foreground font-semibold"
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {item.name}
              </Text>
              {item.location ? (
                <Text
                  className="text-caption font-normal text-muted mt-0.5"
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {item.location}
                </Text>
              ) : null}
            </View>
            <StatusBadge status={item.status} className="shrink-0" />
            <View className="shrink-0">
              <AppIcon name="next" size={IconSizes.sm} tone="muted" />
            </View>
          </Pressable>
        )}
        ListEmptyComponent={
          <EmptyState
            title={isSearching ? 'No matching sites' : emptyTitle}
            description={
              isSearching
                ? `No eligible sites match "${searchQuery.trim()}".`
                : emptyDescription
            }
          />
        }
        contentContainerStyle={{ paddingBottom: 16 }}
      />
    </BottomSheetModal>
  );
}
