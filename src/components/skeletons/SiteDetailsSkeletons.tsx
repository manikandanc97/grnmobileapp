import React from 'react';
import { View, StyleSheet } from 'react-native';
import {
  SkeletonBlock,
  SkeletonCard,
  SkeletonCircle,
  SkeletonImage,
  SkeletonText,
} from '@/components/ui/LoadingSkeleton';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { skeletonSharedStyles } from '@/components/skeletons/skeletonStyles';

export function SiteSpendingChartSkeleton() {
  return (
    <View style={styles.spendingChartContainer}>
      <SkeletonBlock width={96} height={15} borderRadius={Radius.xs} />
      <View style={styles.spendingChartContent}>
        <View style={styles.spendingDonutOuter}>
          <SkeletonCircle size={148} tone="muted" />
          <View style={styles.spendingDonutInner}>
            <SkeletonText width={64} height={15} />
            <SkeletonText width={54} height={11} />
          </View>
        </View>
        <View style={styles.spendingLegend}>
          {[0, 1, 2].map((idx) => (
            <View key={idx} style={styles.spendingLegendRow}>
              <SkeletonCircle size={8} />
              <View style={skeletonSharedStyles.flex1GapXs}>
                <SkeletonText width={62} height={12} />
                <SkeletonBlock width={76} height={14} borderRadius={Radius.xs} />
              </View>
              <SkeletonText width={28} height={12} />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

export function SiteOverviewTabSkeleton() {
  return (
    <View style={styles.tabContent}>
      {/* Hero Cover Image (16:9 matching SiteCoverPhoto) */}
      <SkeletonImage width="100%" height={undefined} borderRadius={Radius.lg} style={{ aspectRatio: 16 / 9 }} />

      {/* Project Info KV Card (4 rows: Location, Start Date, Expected End, Status) */}
      <SkeletonCard padding={Spacing.md} gap={0}>
        {[0, 1, 2].map((idx) => (
          <View key={idx} style={styles.infoKvRowSkeleton}>
            <View style={styles.infoKvLabelSkeleton}>
              <SkeletonBlock width={15} height={15} borderRadius={Radius.xs} tone="muted" />
              <SkeletonText width={74} height={13} />
            </View>
            <SkeletonText width="44%" height={13} />
          </View>
        ))}
        <View style={[styles.infoKvRowSkeleton, { borderBottomWidth: 0 }]}>
          <View style={styles.infoKvLabelSkeleton}>
            <SkeletonBlock width={15} height={15} borderRadius={Radius.xs} tone="muted" />
            <SkeletonText width={52} height={13} />
          </View>
          <SkeletonBlock width={76} height={22} borderRadius={Radius.full} tone="muted" />
        </View>
      </SkeletonCard>

      {/* Project Budget Section */}
      <View style={{ marginTop: Spacing.sm, gap: Spacing.sm }}>
        <SkeletonBlock width={116} height={18} borderRadius={Radius.xs} />
        <SkeletonCard padding={Spacing.md} gap={0}>
          <View style={[skeletonSharedStyles.rowBetween, { marginBottom: Spacing.md }]}>
            <View style={skeletonSharedStyles.flex1GapXs}>
              <SkeletonText width={74} height={11} />
              <SkeletonBlock width={112} height={22} borderRadius={Radius.xs} />
            </View>
            <View style={[skeletonSharedStyles.flex1GapXs, { alignItems: 'flex-end' }]}>
              <SkeletonText width={66} height={11} />
              <SkeletonBlock width={112} height={22} borderRadius={Radius.xs} />
            </View>
          </View>
          <SiteSpendingChartSkeleton />
        </SkeletonCard>
      </View>

      {/* View Full Report Button */}
      <SkeletonBlock width="100%" height={48} borderRadius={Radius.md} />
    </View>
  );
}

export function SiteLabourTabSkeleton() {
  return (
    <SkeletonCard padding={0} gap={0} style={{ overflow: 'hidden' }}>
      <View style={styles.labourHeaderSkeleton}>
        <SkeletonText width="36%" height={12} />
        <SkeletonText width="14%" height={12} />
        <SkeletonText width="22%" height={12} />
      </View>
      {[0, 1, 2, 3].map((row) => (
        <View key={row} style={styles.labourRowSkeleton}>
          <View style={[skeletonSharedStyles.rowCenterGapSm, { flex: 1.5 }]}>
            <SkeletonBlock width={32} height={32} borderRadius={Radius.sm} tone="muted" />
            <View style={skeletonSharedStyles.flex1GapXs}>
              <SkeletonText width="72%" height={13} />
              <SkeletonText width="48%" height={11} />
            </View>
          </View>
          <View style={{ flex: 0.6, alignItems: 'center' }}>
            <SkeletonText width={22} height={14} />
          </View>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <SkeletonBlock width={64} height={15} borderRadius={Radius.xs} />
          </View>
        </View>
      ))}
      <View style={styles.labourFooterSkeleton}>
        <SkeletonBlock width="30%" height={15} borderRadius={Radius.xs} />
        <SkeletonBlock width={26} height={15} borderRadius={Radius.xs} />
        <SkeletonBlock width="24%" height={17} borderRadius={Radius.xs} />
      </View>
    </SkeletonCard>
  );
}

export function SiteMaterialsTabSkeleton({
  subTab = 'stock',
}: {
  subTab?: 'stock' | 'history';
}) {
  return (
    <View style={{ gap: 12 }}>
      {[0, 1, 2].map((idx) =>
        subTab === 'stock' ? (
          <SkeletonCard key={idx} padding={Spacing.md} gap={10}>
            <View style={skeletonSharedStyles.rowBetween}>
              <View style={skeletonSharedStyles.flex1GapXs}>
                <SkeletonBlock width="62%" height={16} borderRadius={Radius.xs} />
                <SkeletonText width="36%" height={12} />
              </View>
              <SkeletonBlock width={86} height={42} borderRadius={Radius.md} tone="muted" />
            </View>
            <View style={skeletonSharedStyles.divider} />
            <View style={skeletonSharedStyles.rowBetween}>
              <SkeletonText width={88} height={12} />
              <SkeletonText width={68} height={12} />
              <SkeletonBlock width={84} height={28} borderRadius={Radius.md} tone="muted" />
            </View>
          </SkeletonCard>
        ) : (
          <SkeletonCard key={idx} padding={Spacing.md} gap={6}>
            <View style={skeletonSharedStyles.rowBetween}>
              <View style={skeletonSharedStyles.flex1GapXs}>
                <SkeletonBlock width="58%" height={16} borderRadius={Radius.xs} />
                <SkeletonText width="74%" height={12} />
                <SkeletonText width="44%" height={11} />
              </View>
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <SkeletonBlock width={76} height={18} borderRadius={Radius.xs} />
                <SkeletonCircle size={22} tone="muted" />
              </View>
            </View>
          </SkeletonCard>
        ),
      )}
    </View>
  );
}

export function SiteDetailsSkeleton({
  activeTab,
  materialSubTab = 'stock',
}: {
  activeTab: 'overview' | 'materials' | 'labor' | 'accounts';
  materialSubTab?: 'stock' | 'history';
}) {
  if (activeTab === 'overview') return <SiteOverviewTabSkeleton />;
  if (activeTab === 'labor') return <SiteLabourTabSkeleton />;
  if (activeTab === 'materials') return <SiteMaterialsTabSkeleton subTab={materialSubTab} />;
  return <SiteCostCashTabSkeleton />;
}

export function SiteCostCashTabSkeleton() {
  return (
    <View style={styles.tabContent}>
      {/* Financial Summary 2x2 Grid Card */}
      <SkeletonCard padding={0} gap={0} style={{ overflow: 'hidden' }}>
        <View style={[skeletonSharedStyles.rowBetween, { paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: Colors.light.borderSubtle }]}>
          <View style={skeletonSharedStyles.rowCenterGapSm}>
            <SkeletonBlock width={128} height={16} borderRadius={Radius.xs} />
            <SkeletonCircle size={18} tone="muted" />
          </View>
          <SkeletonBlock width={28} height={28} borderRadius={Radius.sm} tone="muted" />
        </View>

        <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: Colors.light.borderSubtle }}>
          <View style={{ width: '50%', paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm + 2, gap: 6, borderRightWidth: 1, borderRightColor: Colors.light.borderSubtle }}>
            <SkeletonText width={74} height={11} />
            <SkeletonBlock width={96} height={18} borderRadius={Radius.xs} />
            <SkeletonText width={88} height={11} />
          </View>
          <View style={{ width: '50%', paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm + 2, gap: 6, backgroundColor: Colors.light.surfaceMuted }}>
            <View style={skeletonSharedStyles.rowBetween}>
              <SkeletonText width={88} height={11} />
              <SkeletonBlock width={16} height={16} borderRadius={Radius.xs} />
            </View>
            <SkeletonBlock width={96} height={18} borderRadius={Radius.xs} />
            <SkeletonText width={84} height={11} />
          </View>
        </View>

        <View style={{ flexDirection: 'row' }}>
          <View style={{ width: '50%', paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm + 2, gap: 6, borderRightWidth: 1, borderRightColor: Colors.light.borderSubtle }}>
            <View style={skeletonSharedStyles.rowBetween}>
              <SkeletonText width={92} height={11} />
              <SkeletonBlock width={16} height={16} borderRadius={Radius.xs} />
            </View>
            <SkeletonBlock width={96} height={18} borderRadius={Radius.xs} />
          </View>
          <View style={{ width: '50%', paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm + 2, gap: 6 }}>
            <View style={skeletonSharedStyles.rowBetween}>
              <SkeletonText width={78} height={11} />
              <SkeletonBlock width={16} height={16} borderRadius={Radius.xs} />
            </View>
            <SkeletonBlock width={96} height={18} borderRadius={Radius.xs} />
          </View>
        </View>
      </SkeletonCard>

      {/* Sticky Controls: Segmented Control + Search/Filter */}
      <View style={{ gap: Spacing.smd }}>
        <View style={skeletonSharedStyles.rowCenterGapSm}>
          <SkeletonBlock width="88%" height={42} borderRadius={Radius.md} tone="muted" style={{ flex: 1 }} />
          <SkeletonCircle size={32} tone="muted" />
        </View>
        <View style={skeletonSharedStyles.rowCenterGapSm}>
          <SkeletonBlock width="84%" height={46} borderRadius={Radius.md} style={{ flex: 1 }} />
          <SkeletonBlock width={48} height={46} borderRadius={Radius.md} tone="muted" />
        </View>
      </View>

      {/* All Entries Heading */}
      <View style={skeletonSharedStyles.rowBetween}>
        <SkeletonBlock width={84} height={15} borderRadius={Radius.xs} />
        <SkeletonText width={56} height={12} />
      </View>

      {/* Ledger Entry Rows */}
      {[0, 1, 2].map((idx) => (
        <SkeletonCard key={idx} padding={Spacing.sm + 4} gap={0}>
          <View style={skeletonSharedStyles.rowCenterGapMd}>
            <SkeletonBlock width={36} height={36} borderRadius={Radius.sm} tone="muted" />
            <View style={skeletonSharedStyles.flex1GapXs}>
              <SkeletonBlock width="66%" height={15} borderRadius={Radius.xs} />
              <SkeletonText width="48%" height={12} />
            </View>
            <View style={{ alignItems: 'flex-end', gap: 5 }}>
              <SkeletonBlock width={72} height={15} borderRadius={Radius.xs} />
              <SkeletonText width={48} height={11} />
            </View>
          </View>
        </SkeletonCard>
      ))}
    </View>
  );
}

export function AttendanceBreakdownSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <View>
      {Array.from({ length: rows }).map((_, idx) => (
        <View
          key={idx}
          style={[
            skeletonSharedStyles.rowBetween,
            {
              paddingHorizontal: Spacing.md,
              paddingVertical: Spacing.sm + 2,
              borderBottomWidth: 1,
              borderBottomColor: Colors.light.borderSubtle,
            },
          ]}
        >
          <View style={skeletonSharedStyles.flex1GapXs}>
            <SkeletonText width="56%" height={14} />
            <SkeletonText width="38%" height={11} />
          </View>
          <SkeletonBlock width={68} height={15} borderRadius={Radius.xs} />
        </View>
      ))}
      <View
        style={[
          skeletonSharedStyles.rowBetween,
          {
            paddingHorizontal: Spacing.md,
            paddingVertical: Spacing.sm + 2,
            backgroundColor: Colors.light.surfaceMuted,
          },
        ]}
      >
        <SkeletonText width={110} height={12} />
        <SkeletonBlock width={78} height={16} borderRadius={Radius.xs} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tabContent: {
    gap: Spacing.md,
  },
  spendingChartContainer: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingTop: Spacing.md,
    gap: Spacing.md,
  },
  spendingChartContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
  },
  spendingDonutOuter: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  spendingDonutInner: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  spendingLegend: {
    flex: 1,
    minWidth: 130,
    gap: Spacing.sm,
  },
  spendingLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: 4,
  },
  infoKvRowSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  infoKvLabelSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  labourHeaderSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.brandBg,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  labourRowSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 3,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  labourFooterSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 4,
    backgroundColor: Colors.light.surfaceMuted,
  },
});
