import { EntityActionMenu } from '@/components/actions/EntityActionMenu';
import { UiStyles } from '@/constants/uiStyles';
import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Building2, ChevronRight, MapPin } from 'lucide-react-native';
import { SiteItem } from '@/types/dashboard';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { SiteCoverImage } from '@/components/sites/SiteCoverImage';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';

interface SiteCardProps {
  site: SiteItem;
  onPress?: (site: SiteItem) => void;
  onEdit?: (site: SiteItem) => void;
  onDelete?: (site: SiteItem) => void;
}

export const SiteCard = React.memo(function SiteCard({ site, onPress, onEdit, onDelete }: SiteCardProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Site ${site.name}, ${site.location}`}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={() => onPress?.(site)}
    >
      <View style={styles.row}>
        {/* Left Thumbnail */}
        <SiteCoverImage
          coverImagePath={site.coverImagePath}
          fallbackUrl={site.imageUrl}
          containerStyle={styles.thumbWrapper}
          fallback={<Building2 size={26} color={Colors.light.brand} strokeWidth={2} />}
        />

        {/* Center + Bottom Status */}
        <View style={styles.body}>
          <View style={styles.topRow}>
            <Text style={styles.siteName} numberOfLines={1}>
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
              <ChevronRight size={16} color={Colors.light.textMuted} />
            )}
          </View>

          <View style={styles.bottomRow}>
            <View style={styles.locationWrapper}>
              <MapPin size={13} color={Colors.light.textSecondary} />
              <Text style={styles.locationText} numberOfLines={1}>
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

const styles = StyleSheet.create({
  card: {
    ...UiStyles.card,
    padding: Spacing.smd,
    marginBottom: Spacing.smd,
  },
  cardPressed: {
    transform: [{ scale: 0.985 }],
    backgroundColor: Colors.light.surfaceMuted,
    opacity: 0.92,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.smd,
  },
  thumbWrapper: {
    width: 68,
    height: 68,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  body: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  siteName: {
    flex: 1,
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.smd,
  },
  locationWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    minWidth: 0,
  },
  locationText: {
    flex: 1,
    ...Typography.secondary,
    color: Colors.light.textSecondary,
  },
});
