import React from 'react';
import { View, StyleSheet } from 'react-native';
import {
  SkeletonBlock,
  SkeletonCard,
  SkeletonText,
} from '@/components/ui/LoadingSkeleton';
import { Radius, Spacing } from '@/constants/theme';
import { skeletonSharedStyles } from '@/components/skeletons/skeletonStyles';

function FormFieldSkeleton({ height = 48, labelWidth = 104 }: { height?: number; labelWidth?: number }) {
  return (
    <View style={{ gap: 6 }}>
      <SkeletonText width={labelWidth} height={13} />
      <SkeletonBlock width="100%" height={height} borderRadius={Radius.md} />
    </View>
  );
}

export function SiteFormSkeleton() {
  return (
    <View style={styles.formContent}>
      {/* Compact Horizontal Cover Photo Row */}
      <View style={[skeletonSharedStyles.rowCenterGapSm, { paddingVertical: 8 }]}>
        <SkeletonBlock width={56} height={56} borderRadius={Radius.sm} tone="muted" />
        <View style={{ flex: 1, gap: 6 }}>
          <SkeletonText width={112} height={14} />
          <SkeletonText width={156} height={12} />
        </View>
        <SkeletonBlock width={84} height={36} borderRadius={Radius.sm} tone="muted" />
      </View>
      <FormFieldSkeleton labelWidth={82} />
      <FormFieldSkeleton labelWidth={76} />
      <FormFieldSkeleton labelWidth={92} />
      <FormFieldSkeleton labelWidth={96} height={40} />
      <View style={skeletonSharedStyles.rowBetween}>
        <View style={{ flex: 1 }}>
          <FormFieldSkeleton labelWidth={76} />
        </View>
        <View style={{ flex: 1 }}>
          <FormFieldSkeleton labelWidth={84} />
        </View>
      </View>
      <FormFieldSkeleton labelWidth={104} />
    </View>
  );
}

export function MaterialFormSkeleton() {
  return (
    <View style={styles.formContent}>
      <FormFieldSkeleton labelWidth={76} height={54} />
      <FormFieldSkeleton labelWidth={108} />
      <View style={{ gap: 8 }}>
        <SkeletonText width={84} height={13} />
        <View style={skeletonSharedStyles.rowCenterGapSm}>
          <SkeletonBlock width={82} height={36} borderRadius={Radius.sm} tone="muted" />
          <SkeletonBlock width={76} height={36} borderRadius={Radius.sm} tone="muted" />
          <SkeletonBlock width={90} height={36} borderRadius={Radius.sm} tone="muted" />
        </View>
      </View>
      <View style={skeletonSharedStyles.rowBetween}>
        <View style={{ flex: 1 }}>
          <FormFieldSkeleton labelWidth={72} />
        </View>
        <View style={{ flex: 1 }}>
          <FormFieldSkeleton labelWidth={56} />
        </View>
      </View>
      <FormFieldSkeleton labelWidth={92} />
      <SkeletonCard padding={Spacing.md} gap={8}>
        <View style={skeletonSharedStyles.rowBetween}>
          <SkeletonText width={94} height={13} />
          <SkeletonBlock width={108} height={20} borderRadius={Radius.xs} />
        </View>
      </SkeletonCard>
      <FormFieldSkeleton labelWidth={104} />
    </View>
  );
}

export function ExpenseFormSkeleton() {
  return (
    <View style={styles.formContent}>
      <FormFieldSkeleton labelWidth={76} height={54} />
      <FormFieldSkeleton labelWidth={104} />
      <View style={{ gap: 8 }}>
        <SkeletonText width={82} height={13} />
        <View style={skeletonSharedStyles.rowCenterGapSm}>
          <SkeletonBlock width={88} height={36} borderRadius={Radius.sm} tone="muted" />
          <SkeletonBlock width={78} height={36} borderRadius={Radius.sm} tone="muted" />
          <SkeletonBlock width={84} height={36} borderRadius={Radius.sm} tone="muted" />
        </View>
      </View>
      <View style={skeletonSharedStyles.rowBetween}>
        <View style={{ flex: 1 }}>
          <FormFieldSkeleton labelWidth={72} />
        </View>
        <View style={{ flex: 1 }}>
          <FormFieldSkeleton labelWidth={98} />
        </View>
      </View>
      <FormFieldSkeleton labelWidth={96} />
      <FormFieldSkeleton height={84} labelWidth={68} />
    </View>
  );
}

const styles = StyleSheet.create({
  formContent: {
    padding: Spacing.md,
    gap: Spacing.md,
  },
});
