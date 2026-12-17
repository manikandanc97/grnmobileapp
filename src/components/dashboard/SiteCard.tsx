import { EntityActionMenu } from '@/components/actions/EntityActionMenu';
import React from 'react';
import { View, Pressable } from 'react-native';
import { Building2, ChevronRight, MapPin } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { SiteItem } from '@/types/dashboard';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { SiteCoverImage } from '@/components/sites/SiteCoverImage';
import { useTheme } from '@/hooks/use-theme';

interface SiteCardProps {
  site: SiteItem;
  onPress?: (site: SiteItem) => void;
  onEdit?: (site: SiteItem) => void;
  onDelete?: (site: SiteItem) => void;
}

export const SiteCard = React.memo(function SiteCard({ site, onPress, onEdit, onDelete }: SiteCardProps) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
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
          fallback={<Building2 size={26} color={theme.brand} strokeWidth={2} />}
        />

        {/* Center + Bottom Status */}
        <View className="flex-1 min-w-0 justify-between gap-sm">
          <View className="flex-row items-center justify-between gap-sm">
            <Text className="flex-1 text-card-title font-bold text-foreground" numberOfLines={1}>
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
              <ChevronRight size={16} color={theme.textMuted} />
            )}
          </View>

          <View className="flex-row items-center justify-between gap-smd">
            <View className="flex-1 flex-row items-center gap-xs min-w-0">
              <MapPin size={13} color={theme.textSecondary} />
              <Text className="flex-1 text-secondary text-foreground-secondary" numberOfLines={1}>
                {site.location || site.type}
              </Text>
            </View>
            <StatusBadge status={site.status} />
          </View>
        </View>
      </View>
    </Pressable>
  );
});
