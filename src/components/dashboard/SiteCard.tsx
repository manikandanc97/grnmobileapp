import { EntityActionMenu } from '@/components/actions/EntityActionMenu';
import React from 'react';
import { View, Pressable, Platform } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { MetadataItem } from '@/components/ui/MetadataItem';
import { IconSizes } from '@/constants/theme';
import { Text } from '@/components/primitives/text';
import { SiteItem } from '@/types/dashboard';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { SiteCoverImage } from '@/components/sites/SiteCoverImage';

interface SiteCardProps {
  site: SiteItem;
  onPress?: (site: SiteItem) => void;
  onEdit?: (site: SiteItem) => void;
  onDelete?: (site: SiteItem) => void;
}

export const SiteCard = React.memo(function SiteCard({ site, onPress, onEdit, onDelete }: SiteCardProps) {
  return (
    <Pressable
      accessibilityRole={Platform.OS === 'web' ? undefined : 'button'}
      accessibilityLabel={`Site ${site.name}, ${site.location}`}
      className="bg-surface border border-border rounded-card p-smd mb-smd shadow-sm active:bg-surface-muted active:opacity-90 active:scale-[0.985]"
      onPress={() => onPress?.(site)}
    >
      <View className="flex-row items-center gap-smd">
        {/* Left Thumbnail */}
        <SiteCoverImage
          coverImagePath={site.coverImagePath}
          fallbackUrl={site.imageUrl}
          containerClassName="w-17 h-17 rounded-md bg-brand-bg border border-border items-center justify-center overflow-hidden"
          fallback={<AppIcon name="site" size={IconSizes.lg} tone="brand" />}
        />

        {/* Center + Bottom Status */}
        <View className="flex-1 min-w-0 justify-between gap-sm">
          <View className="flex-row items-center justify-between gap-sm">
            <Text
              className="flex-1 text-card-title font-bold text-foreground"
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {site.name}
            </Text>
            {onEdit || onDelete ? (
              <EntityActionMenu
                title={site.name}
                subtitle={[site.type, site.location].filter(Boolean).join(' • ')}
                accessibilityLabel={`Actions for ${site.name}`}
                editLabel="Edit Site"
                deleteLabel="Delete Site"
                onEdit={onEdit ? () => onEdit(site) : undefined}
                onDelete={onDelete ? () => onDelete(site) : undefined}
              />
            ) : (
              <View className="shrink-0">
                <AppIcon name="next" size={IconSizes.sm} tone="muted" />
              </View>
            )}
          </View>

          <View className="flex-row items-center justify-between gap-smd">
            <MetadataItem
              icon="location"
              text={site.location || site.type}
              className="flex-1"
              textClassName="flex-1"
            />
            <StatusBadge status={site.status} className="shrink-0" />
          </View>
        </View>
      </View>
    </Pressable>
  );
});
