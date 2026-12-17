import React from 'react';
import { View } from 'react-native';
import { Card } from '@/components/primitives/card';
import { EmptyState } from '@/components/ui/EmptyState';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { SiteItem } from '@/types/dashboard';
import { SiteCard } from './SiteCard';

interface ActiveSitesSectionProps {
  sites?: SiteItem[];
  onSitePress?: (site: SiteItem) => void;
  onViewAllPress?: () => void;
  onOpenSitesPress?: () => void;
}

export function ActiveSitesSection({
  sites = [],
  onSitePress,
  onViewAllPress,
  onOpenSitesPress,
}: ActiveSitesSectionProps) {
  return (
    <View className="px-screen-x mt-section-gap">
      <SectionHeader
        title="Active Sites"
        actionLabel="View All"
        actionAccessibilityLabel="View all sites"
        onActionPress={onViewAllPress}
      />

      <View className="gap-0.5">
        {sites.length === 0 ? (
          <Card className="p-0 gap-0">
            <EmptyState
              title="No active sites yet"
              description="Open Sites to choose a project or create a new one."
              actionLabel="Open Sites"
              onAction={onOpenSitesPress}
            />
          </Card>
        ) : (
          sites.map((site) => (
            <SiteCard key={site.id} site={site} onPress={onSitePress} />
          ))
        )}
      </View>
    </View>
  );
}
