import React from 'react';
import { View, StyleSheet } from 'react-native';
import {
  SkeletonBlock,
  SkeletonCard,
  SkeletonCircle,
  SkeletonText,
} from '@/components/ui/LoadingSkeleton';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { skeletonSharedStyles } from '@/components/skeletons/skeletonStyles';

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
        <View style={skeletonSharedStyles.rowBetween}>
          {[0, 1, 2, 3].map((idx) => (
            <SkeletonBlock key={idx} width="23%" height={34} borderRadius={Radius.md} tone="muted" />
          ))}
        </View>
      </SkeletonCard>

      {/* Trade Summary Banner */}
      <SkeletonCard padding={Spacing.md} gap={0}>
        <View style={skeletonSharedStyles.rowBetween}>
          <SkeletonText width={112} height={14} />
          <SkeletonBlock width={80} height={18} borderRadius={Radius.xs} />
        </View>
      </SkeletonCard>
    </View>
  );
}

export function WeeklySalarySkeleton({ groupCount = 2 }: { groupCount?: number }) {
  return (
    <View style={styles.weeklyWrap}>
      {/* Month Navigation + Settings Icon */}
      <View style={skeletonSharedStyles.rowCenterGapSm}>
        <SkeletonCard
          padding={Spacing.xs}
          borderRadius={Radius.md}
          gap={0}
          style={styles.weeklyMonthCard}
        >
          <View style={skeletonSharedStyles.rowBetween}>
            <SkeletonBlock width={36} height={36} borderRadius={Radius.sm} tone="muted" />
            <View style={skeletonSharedStyles.rowCenterGapSm}>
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
        <View style={skeletonSharedStyles.rowCenterGapSm}>
          <SkeletonBlock width={16} height={16} borderRadius={Radius.xs} tone="strong" />
          <SkeletonText width={116} height={12} />
        </View>
        <View style={skeletonSharedStyles.rowCenterGapSm}>
          <SkeletonBlock width={54} height={20} borderRadius={Radius.full} />
          <SkeletonCircle size={20} />
        </View>
      </View>

      {/* Work-Group Salary Cards (collapsed by default) */}
      {Array.from({ length: groupCount }).map((_, idx) => (
        <SkeletonCard key={idx} padding={Spacing.md} gap={0}>
          <View style={skeletonSharedStyles.rowBetween}>
            <View style={[skeletonSharedStyles.rowCenterGapSm, { flex: 1 }]}>
              <SkeletonBlock width={36} height={36} borderRadius={Radius.sm} tone="muted" />
              <View style={skeletonSharedStyles.flex1GapXs}>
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

const styles = StyleSheet.create({
  labourWrap: {
    padding: Spacing.md,
    gap: 12,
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
