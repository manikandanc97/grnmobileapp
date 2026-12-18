import React from 'react';
import { View } from 'react-native';
import {
  SkeletonBlock,
  SkeletonCard,
  SkeletonText,
} from '@/components/ui/LoadingSkeleton';
import { Radius, Spacing } from '@/constants/theme';
import { skeletonSharedStyles } from '@/components/skeletons/skeletonStyles';

export function MaterialDetailsSkeleton() {
  return (
    <View style={skeletonSharedStyles.detailContent}>
      {/* Identity Row */}
      <View style={skeletonSharedStyles.rowCenterGapSm}>
        <SkeletonBlock width={82} height={24} borderRadius={Radius.full} />
        <SkeletonText width={96} height={14} />
      </View>

      {/* Stock Summary Card */}
      <SkeletonCard padding={Spacing.md} gap={14}>
        <View style={skeletonSharedStyles.rowBetween}>
          <SkeletonText width={96} height={13} />
          <SkeletonBlock width={36} height={36} borderRadius={Radius.md} tone="muted" />
        </View>
        <SkeletonBlock width={136} height={32} borderRadius={Radius.xs} />
        <View style={skeletonSharedStyles.divider} />
        <View style={skeletonSharedStyles.rowBetween}>
          <View style={skeletonSharedStyles.flex1GapXs}>
            <SkeletonText width={74} height={12} />
            <SkeletonBlock width={84} height={20} borderRadius={Radius.xs} />
          </View>
          <View style={skeletonSharedStyles.verticalDivider} />
          <View style={[skeletonSharedStyles.flex1GapXs, { paddingLeft: Spacing.sm }]}>
            <SkeletonText width={64} height={12} />
            <SkeletonBlock width={84} height={20} borderRadius={Radius.xs} />
          </View>
        </View>
      </SkeletonCard>

      {/* Purchase & Movement Info Card */}
      <SkeletonCard padding={Spacing.md} gap={12}>
        <SkeletonBlock width={132} height={17} borderRadius={Radius.xs} />
        {[0, 1, 2, 3].map((row) => (
          <View key={row} style={skeletonSharedStyles.rowBetween}>
            <SkeletonText width="36%" height={13} />
            <SkeletonText width="44%" height={13} />
          </View>
        ))}
      </SkeletonCard>
    </View>
  );
}

export function ExpenseDetailsSkeleton() {
  return (
    <View style={skeletonSharedStyles.detailContent}>
      {/* Hero Amount Card */}
      <SkeletonCard padding={Spacing.lg} gap={12}>
        <View style={skeletonSharedStyles.rowBetween}>
          <SkeletonBlock width={76} height={22} borderRadius={Radius.full} tone="muted" />
          <SkeletonBlock width={84} height={24} borderRadius={Radius.full} />
        </View>
        <SkeletonBlock width={156} height={34} borderRadius={Radius.xs} />
        <SkeletonBlock width="72%" height={18} borderRadius={Radius.xs} />
      </SkeletonCard>

      {/* Details Card */}
      <SkeletonCard padding={Spacing.md} gap={14}>
        {[0, 1, 2, 3].map((row) => (
          <View key={row} style={skeletonSharedStyles.rowCenterGapMd}>
            <SkeletonBlock width={36} height={36} borderRadius={Radius.md} tone="muted" />
            <View style={skeletonSharedStyles.flex1GapXs}>
              <SkeletonText width="30%" height={11} />
              <SkeletonText width="62%" height={14} />
            </View>
          </View>
        ))}
      </SkeletonCard>
    </View>
  );
}
