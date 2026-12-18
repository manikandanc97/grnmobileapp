import React from 'react';
import { View, StyleSheet } from 'react-native';
import {
  SkeletonBlock,
  SkeletonCard,
  SkeletonCircle,
  SkeletonImage,
  SkeletonText,
} from '@/components/ui/LoadingSkeleton';
import { Radius, Spacing } from '@/constants/theme';
import { skeletonSharedStyles } from '@/components/skeletons/skeletonStyles';

export function SiteCardSkeleton() {
  return (
    <SkeletonCard padding={12} style={styles.siteCard}>
      <View style={styles.siteCardRow}>
        <SkeletonImage width={68} height={68} borderRadius={Radius.md} />
        <View style={styles.siteCardBody}>
          <View style={skeletonSharedStyles.rowBetween}>
            <SkeletonBlock width="68%" height={17} borderRadius={Radius.xs} />
            <SkeletonCircle size={22} tone="muted" />
          </View>
          <View style={skeletonSharedStyles.rowBetween}>
            <SkeletonText width="54%" height={13} />
            <SkeletonBlock width={72} height={22} borderRadius={Radius.full} />
          </View>
        </View>
      </View>
    </SkeletonCard>
  );
}

export function SitesListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View style={skeletonSharedStyles.listWrap}>
      {Array.from({ length: count }).map((_, idx) => (
        <SiteCardSkeleton key={idx} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  siteCard: {
    marginBottom: 0,
  },
  siteCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 4,
  },
  siteCardBody: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'space-between',
    gap: 10,
  },
});
