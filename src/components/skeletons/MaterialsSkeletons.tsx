import React from 'react';
import { View } from 'react-native';
import {
  SkeletonBlock,
  SkeletonCard,
  SkeletonCircle,
  SkeletonText,
} from '@/components/ui/LoadingSkeleton';
import { Radius, Spacing } from '@/constants/theme';
import { skeletonSharedStyles } from '@/components/skeletons/skeletonStyles';

export function MaterialCardSkeleton({ tab = 'stock' }: { tab?: 'stock' | 'history' }) {
  return tab === 'stock' ? (
    <SkeletonCard padding={Spacing.md} gap={10}>
      <View style={skeletonSharedStyles.rowBetween}>
        <View style={skeletonSharedStyles.flex1GapXs}>
          <SkeletonBlock width="62%" height={17} borderRadius={Radius.xs} />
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
    <SkeletonCard padding={Spacing.md} gap={6}>
      <View style={skeletonSharedStyles.rowBetween}>
        <View style={skeletonSharedStyles.flex1GapXs}>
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
    <View style={skeletonSharedStyles.listWrap}>
      {Array.from({ length: count }).map((_, idx) => (
        <MaterialCardSkeleton key={idx} tab={tab} />
      ))}
    </View>
  );
}
