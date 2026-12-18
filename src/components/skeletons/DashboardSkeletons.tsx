import React from 'react';
import { View, StyleSheet } from 'react-native';
import {
  SkeletonBlock,
  SkeletonCard,
  SkeletonCircle,
  SkeletonText,
} from '@/components/ui/LoadingSkeleton';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { SiteCardSkeleton } from '@/components/skeletons/SitesListSkeletons';
import { skeletonSharedStyles } from '@/components/skeletons/skeletonStyles';

export function DashboardOverviewSkeleton() {
  return (
    <View style={styles.dashContainer}>
      {/* Title + Scope Badge */}
      <View style={styles.dashTopRow}>
        <SkeletonBlock width={160} height={26} borderRadius={Radius.sm} />
        <SkeletonBlock width={118} height={24} borderRadius={Radius.full} />
      </View>

      {/* Full-width Total Project Budget Card */}
      <SkeletonCard style={styles.dashMetricCard} padding={Spacing.md} gap={10}>
        <View style={skeletonSharedStyles.rowCenterGapSm}>
          <SkeletonBlock width={28} height={28} borderRadius={Radius.sm} tone="muted" />
          <View style={skeletonSharedStyles.flex1GapXs}>
            <SkeletonText width={140} height={14} />
            <SkeletonText width={110} height={11} />
          </View>
        </View>
        <SkeletonBlock width="52%" height={28} borderRadius={Radius.xs} />
        <View style={{ gap: 6 }}>
          <View style={skeletonSharedStyles.rowBetween}>
            <SkeletonText width={108} height={12} />
            <SkeletonText width={36} height={12} />
          </View>
          <SkeletonBlock width="100%" height={7} borderRadius={Radius.full} tone="muted" />
        </View>
      </SkeletonCard>

      {/* 2-Column Financial Row */}
      <View style={styles.dashGridRow}>
        {[0, 1].map((idx) => (
          <SkeletonCard key={idx} style={styles.dashMetricCard} padding={Spacing.md} gap={6}>
            <View style={skeletonSharedStyles.rowCenterGapSm}>
              <SkeletonBlock width={28} height={28} borderRadius={Radius.sm} tone="muted" />
              <SkeletonText width={80} height={13} />
            </View>
            <SkeletonBlock width="68%" height={22} borderRadius={Radius.xs} />
            <SkeletonText width="76%" height={12} />
          </SkeletonCard>
        ))}
      </View>

      {/* Project Overview Donut Card */}
      <SkeletonCard style={styles.dashOverviewCard} padding={Spacing.md} gap={Spacing.sm}>
        <View style={skeletonSharedStyles.rowBetween}>
          <SkeletonBlock width={132} height={18} borderRadius={Radius.xs} />
          <SkeletonBlock width={68} height={22} borderRadius={Radius.xs} />
        </View>
        <View style={styles.donutSkeletonRow}>
          <View style={styles.donutRingOuter}>
            <SkeletonCircle size={128} tone="muted" />
            <View style={styles.donutRingInner}>
              <SkeletonText width={40} height={16} />
              <SkeletonText width={56} height={10} />
            </View>
          </View>
          <View style={styles.donutLegend}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={skeletonSharedStyles.rowCenterGapSm}>
                <SkeletonCircle size={10} />
                <View style={skeletonSharedStyles.flex1GapXs}>
                  <SkeletonText width="72%" height={12} />
                </View>
                <SkeletonText width={24} height={12} />
              </View>
            ))}
          </View>
        </View>
      </SkeletonCard>
    </View>
  );
}

export function ActiveSitesSkeleton({ count = 2 }: { count?: number }) {
  return (
    <View style={styles.dashActiveSites}>
      <View style={skeletonSharedStyles.rowBetween}>
        <SkeletonBlock width={112} height={20} borderRadius={Radius.xs} />
        <SkeletonBlock width={58} height={20} borderRadius={Radius.xs} />
      </View>
      <View style={{ gap: 10, marginTop: Spacing.md }}>
        {Array.from({ length: count }).map((_, idx) => (
          <SiteCardSkeleton key={idx} />
        ))}
      </View>
    </View>
  );
}

export function DashboardSkeleton() {
  return (
    <View>
      <DashboardOverviewSkeleton />
      <ActiveSitesSkeleton count={2} />
    </View>
  );
}

const styles = StyleSheet.create({
  dashContainer: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    gap: Spacing.smd,
  },
  dashTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dashGridRow: {
    flexDirection: 'row',
    gap: Spacing.smd,
  },
  dashMetricCard: {
    flex: 1,
    justifyContent: 'space-between',
    borderLeftWidth: 3,
    borderLeftColor: Colors.light.borderStrong,
  },
  dashOverviewCard: {
    marginTop: 0,
  },
  dashActiveSites: {
    paddingHorizontal: Spacing.md,
    marginTop: Spacing.lg,
  },
  donutSkeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.xs,
  },
  donutRingOuter: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  donutRingInner: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  donutLegend: {
    flex: 1,
    gap: 12,
  },
});
