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

export function SearchResultsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View style={styles.listContent}>
      <View style={[skeletonSharedStyles.rowBetween, { paddingTop: Spacing.xs, paddingHorizontal: Spacing.xs }]}>
        <SkeletonText width={72} height={12} />
        <SkeletonText width={58} height={11} />
      </View>
      {Array.from({ length: count }).map((_, idx) => (
        <SkeletonCard key={idx} padding={14} gap={0}>
          <View style={skeletonSharedStyles.rowCenterGapMd}>
            <SkeletonBlock width={36} height={36} borderRadius={Radius.md} tone="muted" />
            <View style={skeletonSharedStyles.flex1GapXs}>
              <SkeletonBlock width="64%" height={15} borderRadius={Radius.xs} />
              <SkeletonText width="48%" height={12} />
            </View>
            <View style={{ alignItems: 'flex-end', gap: 5 }}>
              <SkeletonBlock width={72} height={15} borderRadius={Radius.xs} />
              <SkeletonText width={56} height={11} />
            </View>
          </View>
        </SkeletonCard>
      ))}
    </View>
  );
}

export function PdfReportPreviewSkeleton() {
  return (
    <View style={styles.pdfPreviewWrap}>
      {/* Document page sheet */}
      <SkeletonCard padding={Spacing.md} gap={Spacing.md} style={styles.pdfPageCard}>
        {/* Report header */}
        <View style={skeletonSharedStyles.rowBetween}>
          <View style={skeletonSharedStyles.flex1GapXs}>
            <SkeletonBlock width="62%" height={20} borderRadius={Radius.xs} />
            <SkeletonText width="44%" height={12} />
          </View>
          <SkeletonBlock width={64} height={24} borderRadius={Radius.sm} tone="muted" />
        </View>
        <View style={skeletonSharedStyles.divider} />

        {/* Summary strip */}
        <View style={skeletonSharedStyles.rowBetween}>
          {[0, 1, 2].map((idx) => (
            <View key={idx} style={skeletonSharedStyles.flex1GapXs}>
              <SkeletonText width="64%" height={10} />
              <SkeletonBlock width="84%" height={17} borderRadius={Radius.xs} />
            </View>
          ))}
        </View>

        {/* Table header + rows */}
        <View style={styles.pdfTableSkeleton}>
          <View style={[skeletonSharedStyles.rowBetween, { paddingVertical: 8, paddingHorizontal: Spacing.sm, backgroundColor: Colors.light.surfaceMuted }]}>
            <SkeletonText width="26%" height={11} />
            <SkeletonText width="32%" height={11} />
            <SkeletonText width="20%" height={11} />
          </View>
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <View
              key={row}
              style={[
                skeletonSharedStyles.rowBetween,
                {
                  paddingVertical: 10,
                  paddingHorizontal: Spacing.sm,
                  borderTopWidth: 1,
                  borderTopColor: Colors.light.borderSubtle,
                },
              ]}
            >
              <SkeletonText width="24%" height={12} />
              <SkeletonText width="38%" height={12} />
              <SkeletonBlock width="20%" height={13} borderRadius={Radius.xs} />
            </View>
          ))}
        </View>
      </SkeletonCard>

      {/* Bottom zoom/page toolbar */}
      <View style={[skeletonSharedStyles.rowBetween, { paddingHorizontal: Spacing.xs }]}>
        <SkeletonBlock width={104} height={36} borderRadius={Radius.md} tone="muted" />
        <SkeletonBlock width={120} height={36} borderRadius={Radius.md} tone="muted" />
      </View>
    </View>
  );
}

export function NotificationsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <View style={skeletonSharedStyles.detailContent}>
      {Array.from({ length: count }).map((_, idx) => (
        <SkeletonCard key={idx} padding={Spacing.md} gap={0}>
          <View style={skeletonSharedStyles.rowCenterGapMd}>
            <SkeletonCircle size={42} tone="muted" />
            <View style={skeletonSharedStyles.flex1GapXs}>
              <View style={skeletonSharedStyles.rowBetween}>
                <SkeletonBlock width="60%" height={15} borderRadius={Radius.xs} />
                <SkeletonText width={48} height={11} />
              </View>
              <SkeletonText width="92%" height={12} />
              <SkeletonText width="64%" height={12} />
            </View>
          </View>
        </SkeletonCard>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  listContent: {
    padding: Spacing.md,
    gap: 10,
  },
  pdfPreviewWrap: {
    flex: 1,
    backgroundColor: Colors.light.surfaceMuted,
    padding: Spacing.sm,
    gap: Spacing.sm,
  },
  pdfPageCard: {
    flex: 1,
  },
  pdfTableSkeleton: {
    borderWidth: 1,
    borderColor: Colors.light.borderSubtle,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
});
