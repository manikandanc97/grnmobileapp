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

/* ─── 1. Dashboard Skeleton ────────────────────────────────────────────────── */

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
        <View style={styles.rowCenterGapSm}>
          <SkeletonBlock width={28} height={28} borderRadius={Radius.sm} tone="muted" />
          <View style={styles.flex1GapXs}>
            <SkeletonText width={140} height={14} />
            <SkeletonText width={110} height={11} />
          </View>
        </View>
        <SkeletonBlock width="52%" height={28} borderRadius={Radius.xs} />
        <View style={{ gap: 6 }}>
          <View style={styles.rowBetween}>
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
            <View style={styles.rowCenterGapSm}>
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
        <View style={styles.rowBetween}>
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
              <View key={i} style={styles.rowCenterGapSm}>
                <SkeletonCircle size={10} />
                <View style={styles.flex1GapXs}>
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
      <View style={styles.rowBetween}>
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

/* ─── 2. Sites List Skeleton ───────────────────────────────────────────────── */

export function SiteCardSkeleton() {
  return (
    <SkeletonCard padding={12} style={styles.siteCard}>
      <View style={styles.siteCardRow}>
        <SkeletonImage width={68} height={68} borderRadius={Radius.md} />
        <View style={styles.siteCardBody}>
          <View style={styles.rowBetween}>
            <SkeletonBlock width="68%" height={17} borderRadius={Radius.xs} />
            <SkeletonCircle size={22} tone="muted" />
          </View>
          <View style={styles.rowBetween}>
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
    <View style={styles.listWrap}>
      {Array.from({ length: count }).map((_, idx) => (
        <SiteCardSkeleton key={idx} />
      ))}
    </View>
  );
}

/* ─── 3. Materials List Skeleton ───────────────────────────────────────────── */

export function MaterialCardSkeleton({ tab = 'stock' }: { tab?: 'stock' | 'history' }) {
  return tab === 'stock' ? (
    <SkeletonCard padding={Spacing.md} gap={10}>
      <View style={styles.rowBetween}>
        <View style={styles.flex1GapXs}>
          <SkeletonBlock width="62%" height={17} borderRadius={Radius.xs} />
          <SkeletonText width="36%" height={12} />
        </View>
        <SkeletonBlock width={86} height={42} borderRadius={Radius.md} tone="muted" />
      </View>
      <View style={styles.divider} />
      <View style={styles.rowBetween}>
        <SkeletonText width={88} height={12} />
        <SkeletonText width={68} height={12} />
        <SkeletonBlock width={84} height={28} borderRadius={Radius.md} tone="muted" />
      </View>
    </SkeletonCard>
  ) : (
    <SkeletonCard padding={Spacing.md} gap={6}>
      <View style={styles.rowBetween}>
        <View style={styles.flex1GapXs}>
          <SkeletonBlock width="58%" height={17} borderRadius={Radius.xs} />
          <SkeletonText width="74%" height={12} />
          <SkeletonText width="44%" height={11} />
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <SkeletonBlock width={78} height={18} borderRadius={Radius.xs} />
          <SkeletonCircle size={22} tone="muted" />
        </View>
      </View>
    </SkeletonCard>
  );
}

export function MaterialsListSkeleton({
  tab = 'stock',
  count = 4,
}: {
  tab?: 'stock' | 'history';
  count?: number;
}) {
  return (
    <View style={styles.listWrap}>
      {Array.from({ length: count }).map((_, idx) => (
        <MaterialCardSkeleton key={idx} tab={tab} />
      ))}
    </View>
  );
}

/* ─── 4. Daily Labour Attendance Skeleton ──────────────────────────────────── */

export function DailyLabourSkeleton() {
  return (
    <View style={styles.labourWrap}>
      {/* 3-Column Attendance Card Grid */}
      <View style={styles.labourGridRow}>
        {[0, 1, 2].map((idx) => (
          <SkeletonCard key={idx} style={styles.labourGridCard} padding={Spacing.sm + 2} gap={8}>
            <SkeletonText width="72%" height={13} />
            <SkeletonCircle size={54} tone="muted" />
            <View style={styles.labourStepperRow}>
              <SkeletonBlock width={26} height={26} borderRadius={Radius.sm} tone="muted" />
              <SkeletonBlock width={24} height={22} borderRadius={Radius.xs} />
              <SkeletonBlock width={26} height={26} borderRadius={Radius.sm} tone="muted" />
            </View>
            <SkeletonText width="56%" height={11} />
            <SkeletonBlock width={64} height={22} borderRadius={Radius.full} tone="muted" />
          </SkeletonCard>
        ))}
      </View>

      {/* Shift Selector Row */}
      <SkeletonCard padding={Spacing.sm + 2} gap={8}>
        <SkeletonText width={86} height={12} />
        <View style={styles.rowBetween}>
          {[0, 1, 2, 3].map((idx) => (
            <SkeletonBlock key={idx} width="23%" height={34} borderRadius={Radius.md} tone="muted" />
          ))}
        </View>
      </SkeletonCard>

      {/* Trade Summary Banner */}
      <SkeletonCard padding={Spacing.md} gap={0}>
        <View style={styles.rowBetween}>
          <SkeletonText width={112} height={14} />
          <SkeletonBlock width={80} height={18} borderRadius={Radius.xs} />
        </View>
      </SkeletonCard>
    </View>
  );
}

/* ─── 5. Weekly Salary Skeleton ────────────────────────────────────────────── */

export function WeeklySalarySkeleton({ groupCount = 2 }: { groupCount?: number }) {
  return (
    <View style={styles.weeklyWrap}>
      {/* Month Navigation + Settings Icon */}
      <View style={styles.rowCenterGapSm}>
        <SkeletonCard
          padding={Spacing.xs}
          borderRadius={Radius.md}
          gap={0}
          style={styles.weeklyMonthCard}
        >
          <View style={styles.rowBetween}>
            <SkeletonBlock width={36} height={36} borderRadius={Radius.sm} tone="muted" />
            <View style={styles.rowCenterGapSm}>
              <SkeletonText width={88} height={14} />
              <SkeletonBlock width={54} height={20} borderRadius={Radius.full} tone="muted" />
            </View>
            <SkeletonBlock width={36} height={36} borderRadius={Radius.sm} tone="muted" />
          </View>
        </SkeletonCard>
        <SkeletonCard
          padding={0}
          borderRadius={Radius.md}
          gap={0}
          style={styles.weeklySettingsBtn}
        >
          <SkeletonBlock width={20} height={20} borderRadius={Radius.xs} tone="muted" />
        </SkeletonCard>
      </View>

      {/* Compact Equal-Width Week Selectors */}
      <View style={styles.weeklyWeeksRow}>
        {[0, 1, 2, 3].map((idx) => (
          <SkeletonCard
            key={idx}
            padding={Spacing.xs}
            borderRadius={Radius.md}
            gap={4}
            style={styles.weeklyWeekBtn}
          >
            <SkeletonText width={30} height={10} />
            <SkeletonBlock width={14} height={16} borderRadius={Radius.xs} />
          </SkeletonCard>
        ))}
      </View>

      {/* Selected Date Range Bar */}
      <View style={styles.weeklyDateRangeBar}>
        <View style={styles.rowCenterGapSm}>
          <SkeletonBlock width={16} height={16} borderRadius={Radius.xs} tone="strong" />
          <SkeletonText width={116} height={12} />
        </View>
        <View style={styles.rowCenterGapSm}>
          <SkeletonBlock width={54} height={20} borderRadius={Radius.full} />
          <SkeletonCircle size={20} />
        </View>
      </View>

      {/* Work-Group Salary Cards (collapsed by default) */}
      {Array.from({ length: groupCount }).map((_, idx) => (
        <SkeletonCard key={idx} padding={Spacing.md} gap={0}>
          <View style={styles.rowBetween}>
            <View style={[styles.rowCenterGapSm, { flex: 1 }]}>
              <SkeletonBlock width={36} height={36} borderRadius={Radius.sm} tone="muted" />
              <View style={styles.flex1GapXs}>
                <SkeletonBlock width="48%" height={16} borderRadius={Radius.xs} />
                <SkeletonText width="32%" height={11} />
              </View>
            </View>
            <SkeletonCircle size={28} tone="muted" />
          </View>

          <View style={styles.weeklyGridBox}>
            <View style={[styles.weeklyGridCell, styles.weeklyGridCellBorder]}>
              <SkeletonText width={64} height={11} />
              <SkeletonBlock width={76} height={15} borderRadius={Radius.xs} />
            </View>
            <View style={[styles.weeklyGridCell, { alignItems: 'flex-end' }]}>
              <SkeletonText width={70} height={11} />
              <SkeletonBlock width={82} height={15} borderRadius={Radius.xs} />
            </View>
          </View>
        </SkeletonCard>
      ))}

      {/* Weekly Salary Summary & Action Card */}
      <SkeletonCard padding={Spacing.md} gap={Spacing.sm} style={styles.weeklySummaryCard}>
        <SkeletonBlock width={156} height={17} borderRadius={Radius.xs} />
        <View style={styles.weeklySummaryBox}>
          {[0, 1, 2].map((rowIdx) => (
            <View
              key={rowIdx}
              style={[
                styles.weeklySummaryRow,
                rowIdx < 2 && styles.weeklySummaryRowBorder,
              ]}
            >
              <SkeletonText width={rowIdx === 1 ? 112 : 84} height={12} />
              <SkeletonBlock width={76} height={15} borderRadius={Radius.xs} />
            </View>
          ))}
        </View>
        <SkeletonBlock width="100%" height={48} borderRadius={Radius.md} />
      </SkeletonCard>
    </View>
  );
}

/* ─── 6. Expenses List Skeleton ────────────────────────────────────────────── */

export function ExpenseCardSkeleton() {
  return (
    <SkeletonCard padding={Spacing.md} gap={10}>
      <View style={styles.rowBetween}>
        <SkeletonBlock width={86} height={22} borderRadius={Radius.xs} tone="muted" />
        <SkeletonBlock width={68} height={22} borderRadius={Radius.full} />
      </View>
      <SkeletonBlock width="76%" height={17} borderRadius={Radius.xs} />
      <View style={styles.rowCenterGapSm}>
        <SkeletonText width="38%" height={12} />
        <SkeletonText width="28%" height={12} />
      </View>
      <View style={styles.divider} />
      <View style={styles.rowBetween}>
        <SkeletonBlock width={96} height={20} borderRadius={Radius.xs} />
        <SkeletonCircle size={24} tone="muted" />
      </View>
    </SkeletonCard>
  );
}

export function ExpensesListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View style={styles.listWrap}>
      {/* ExpenseSummaryCard */}
      <SkeletonCard padding={20} gap={16}>
        <View style={styles.rowBetween}>
          <View style={styles.flex1GapXs}>
            <SkeletonText width={108} height={11} />
            <SkeletonBlock width={148} height={30} borderRadius={Radius.xs} />
          </View>
          <SkeletonBlock width={72} height={26} borderRadius={Radius.full} tone="muted" />
        </View>
        <View style={styles.expenseStatsBox}>
          <View style={styles.expenseStatItem}>
            <SkeletonText width={80} height={11} />
            <SkeletonBlock width={92} height={18} borderRadius={Radius.xs} />
          </View>
          <View style={styles.verticalDivider} />
          <View style={styles.expenseStatItem}>
            <SkeletonText width={68} height={11} />
            <SkeletonBlock width={92} height={18} borderRadius={Radius.xs} />
          </View>
        </View>
      </SkeletonCard>

      {/* ExpenseCard items */}
      {Array.from({ length: count }).map((_, idx) => (
        <ExpenseCardSkeleton key={idx} />
      ))}
    </View>
  );
}

/* ─── 7. Reports Skeleton (removed) ─────────────────────────────────────────── */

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
  dashGrid: {
    gap: Spacing.smd,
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
  labourGridRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  labourGridCard: {
    flex: 1,
    alignItems: 'center',
  },
  labourStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    gap: 4,
  },
  expenseStatsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.background,
    borderRadius: Radius.lg,
    padding: 6,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  expenseStatItem: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 6,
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
  listWrap: {
    padding: Spacing.md,
    gap: 12,
  },
  labourWrap: {
    padding: Spacing.md,
    gap: 12,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  rowCenterGapSm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  rowCenterGapMd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 4,
  },
  flex1GapXs: {
    flex: 1,
    gap: 6,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.light.borderSubtle,
  },
  verticalDivider: {
    width: 1,
    height: 36,
    backgroundColor: Colors.light.borderSubtle,
  },
  weeklyWrap: {
    gap: Spacing.smd,
  },
  weeklyMonthCard: {
    flex: 1,
    minHeight: 48,
    justifyContent: 'center',
  },
  weeklySettingsBtn: {
    width: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weeklyWeeksRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: Spacing.xs,
  },
  weeklyWeekBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weeklyDateRangeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surfaceMuted,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.borderSubtle,
    paddingHorizontal: Spacing.smd,
    paddingVertical: Spacing.xs + 2,
  },
  weeklyGridBox: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: Colors.light.surfaceMuted,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderSubtle,
    marginTop: Spacing.smd,
    overflow: 'hidden',
  },
  weeklyGridCell: {
    flex: 1,
    paddingHorizontal: Spacing.smd,
    paddingVertical: Spacing.sm,
    gap: 4,
  },
  weeklyGridCellBorder: {
    borderRightWidth: 1,
    borderRightColor: Colors.light.borderSubtle,
  },
  weeklySummaryCard: {
    borderColor: Colors.light.borderStrong,
  },
  weeklySummaryBox: {
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.borderSubtle,
    overflow: 'hidden',
  },
  weeklySummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  weeklySummaryRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
});
