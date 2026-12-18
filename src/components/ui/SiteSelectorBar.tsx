import React, { useState } from 'react';
import { View, Pressable } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import {
  BottomSheetFlatList,
  BottomSheetModal,
} from '@/components/ui/BottomSheetModal';
import { SiteItem } from '@/types/dashboard';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';

interface SiteSelectorBarProps {
  sites: SiteItem[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  allowAll?: boolean;
  allLabel?: string;
}

export function SiteSelectorBar({
  sites,
  selectedSiteId,
  onSelectSite,
  allowAll = false,
  allLabel = 'All Sites',
}: SiteSelectorBarProps) {
  const [modalVisible, setModalVisible] = useState(false);

  const selectedSite = sites.find((s) => s.id === selectedSiteId);
  const displayLabel =
    selectedSiteId === 'all' && allowAll
      ? allLabel
      : selectedSite?.name || (sites.length > 0 ? 'Select Site' : 'No Sites');

  const options: { id: string; name: string; location?: string }[] = [
    ...(allowAll ? [{ id: 'all', name: allLabel, location: 'Combined across all sites' }] : []),
    ...sites.map((s) => ({ id: s.id, name: s.name, location: s.location })),
  ];

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Selected site: ${displayLabel}`}
        accessibilityState={{ expanded: modalVisible }}
        onPress={() => setModalVisible(true)}
        className="flex-row items-center justify-between bg-surface border border-border rounded-md px-smd py-sm min-h-touch-min shadow-sm active:opacity-75"
      >
        <View className="flex-row items-center gap-2.5 flex-1 min-w-0">
          <View className="w-8 h-8 rounded-sm bg-brand-bg items-center justify-center">
            <AppIcon name="site" size={IconSizes.sm} tone="brand" />
          </View>
          <View className="flex-1 min-w-0">
            <Text
              className="text-body font-semibold text-foreground"
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {displayLabel}
            </Text>
            {selectedSite?.location ? (
              <Text
                className="text-caption font-normal text-muted"
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {selectedSite.location}
              </Text>
            ) : null}
          </View>
        </View>
        <View className="shrink-0">
          <AppIcon name="expand" size={IconSizes.md} tone="brand" />
        </View>
      </Pressable>

      <BottomSheetModal
        visible={modalVisible}
        title="Select Site"
        onClose={() => setModalVisible(false)}
        closeAccessibilityLabel="Close site selector"
        maxHeight="65%"
        keyboardAware={false}
      >
        <BottomSheetFlatList
          data={options}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => {
            const active = item.id === selectedSiteId;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  onSelectSite(item.id);
                  setModalVisible(false);
                }}
                className={cn(
                  'flex-row items-center justify-between min-h-touch-min py-smd px-smd rounded-md mb-xs active:opacity-75',
                  active && 'bg-brand-bg'
                )}
              >
                <View className="flex-1 min-w-0 pr-sm">
                  <Text
                    className={cn(
                      'text-card-title text-foreground',
                      active && 'text-brand font-bold'
                    )}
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
                {active ? (
                  <View className="shrink-0">
                    <AppIcon name="check" size={IconSizes.md} tone="brand" />
                  </View>
                ) : null}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <Text className="text-body text-foreground-secondary text-center py-xl">
              No sites available. Create a site first.
            </Text>
          }
          contentContainerStyle={{ paddingBottom: 16 }}
        />
      </BottomSheetModal>
    </>
  );
}
