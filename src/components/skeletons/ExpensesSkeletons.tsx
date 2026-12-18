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

export function ExpenseCardSkeleton() {
  return (
    <SkeletonCard padding={Spacing.md} gap={10}>
      <View style={skeletonSharedStyles.rowBetween}>
        <SkeletonBlock width={86} height={22} borderRadius={Radius.xs} tone="muted" />
        <SkeletonBlock width={68} height={22} borderRadius={Radius.full} />
      </View>
      <SkeletonBlock width="76%" height={17} borderRadius={Radius.xs} />
      <View style={skeletonSharedStyles.rowCenterGapSm}>
        <SkeletonText width="38%" height={12} />
        <SkeletonText width="28%" height={12} />
      </View>
      <View style={skeletonSharedStyles.divider} />
      <View style={skeletonSharedStyles.rowBetween}>
        <SkeletonBlock width={96} height={20} borderRadius={Radius.xs} />
        <SkeletonCircle size={24} tone="muted" />
      </View>
    </SkeletonCard>
  );
}

export function ExpensesListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View style={skeletonSharedStyles.listWrap}>
      {/* ExpenseSummaryCard */}
      <SkeletonCard padding={20} gap={16}>
        <View style={skeletonSharedStyles.rowBetween}>
          <View style={skeletonSharedStyles.flex1GapXs}>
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
          <View style={skeletonSharedStyles.verticalDivider} />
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

const styles = StyleSheet.create({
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
});
