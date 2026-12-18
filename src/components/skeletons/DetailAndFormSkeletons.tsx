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

/* ─── 1. Site Details Tab Skeletons ────────────────────────────────────────── */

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
              <View style={styles.flex1GapXs}>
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
          <View style={[styles.rowBetween, { marginBottom: Spacing.md }]}>
            <View style={styles.flex1GapXs}>
              <SkeletonText width={74} height={11} />
              <SkeletonBlock width={112} height={22} borderRadius={Radius.xs} />
            </View>
            <View style={[styles.flex1GapXs, { alignItems: 'flex-end' }]}>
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
          <View style={[styles.rowCenterGapSm, { flex: 1.5 }]}>
            <SkeletonBlock width={32} height={32} borderRadius={Radius.sm} tone="muted" />
            <View style={styles.flex1GapXs}>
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
            <View style={styles.rowBetween}>
              <View style={styles.flex1GapXs}>
                <SkeletonBlock width="62%" height={16} borderRadius={Radius.xs} />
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
          <SkeletonCard key={idx} padding={Spacing.md} gap={6}>
            <View style={styles.rowBetween}>
              <View style={styles.flex1GapXs}>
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
        <View style={[styles.rowBetween, { paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: Colors.light.borderSubtle }]}>
          <View style={styles.rowCenterGapSm}>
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
            <View style={styles.rowBetween}>
              <SkeletonText width={88} height={11} />
              <SkeletonBlock width={16} height={16} borderRadius={Radius.xs} />
            </View>
            <SkeletonBlock width={96} height={18} borderRadius={Radius.xs} />
            <SkeletonText width={84} height={11} />
          </View>
        </View>

        <View style={{ flexDirection: 'row' }}>
          <View style={{ width: '50%', paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm + 2, gap: 6, borderRightWidth: 1, borderRightColor: Colors.light.borderSubtle }}>
            <View style={styles.rowBetween}>
              <SkeletonText width={92} height={11} />
              <SkeletonBlock width={16} height={16} borderRadius={Radius.xs} />
            </View>
            <SkeletonBlock width={96} height={18} borderRadius={Radius.xs} />
          </View>
          <View style={{ width: '50%', paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm + 2, gap: 6 }}>
            <View style={styles.rowBetween}>
              <SkeletonText width={78} height={11} />
              <SkeletonBlock width={16} height={16} borderRadius={Radius.xs} />
            </View>
            <SkeletonBlock width={96} height={18} borderRadius={Radius.xs} />
          </View>
        </View>
      </SkeletonCard>

      {/* Sticky Controls: Segmented Control + Search/Filter */}
      <View style={{ gap: Spacing.smd }}>
        <View style={styles.rowCenterGapSm}>
          <SkeletonBlock width="88%" height={42} borderRadius={Radius.md} tone="muted" style={{ flex: 1 }} />
          <SkeletonCircle size={32} tone="muted" />
        </View>
        <View style={styles.rowCenterGapSm}>
          <SkeletonBlock width="84%" height={46} borderRadius={Radius.md} style={{ flex: 1 }} />
          <SkeletonBlock width={48} height={46} borderRadius={Radius.md} tone="muted" />
        </View>
      </View>

      {/* All Entries Heading */}
      <View style={styles.rowBetween}>
        <SkeletonBlock width={84} height={15} borderRadius={Radius.xs} />
        <SkeletonText width={56} height={12} />
      </View>

      {/* Ledger Entry Rows */}
      {[0, 1, 2].map((idx) => (
        <SkeletonCard key={idx} padding={Spacing.sm + 4} gap={0}>
          <View style={styles.rowCenterGapMd}>
            <SkeletonBlock width={36} height={36} borderRadius={Radius.sm} tone="muted" />
            <View style={styles.flex1GapXs}>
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

/* ─── 2. Material Details Skeleton ─────────────────────────────────────────── */

export function MaterialDetailsSkeleton() {
  return (
    <View style={styles.detailContent}>
      {/* Identity Row */}
      <View style={styles.rowCenterGapSm}>
        <SkeletonBlock width={82} height={24} borderRadius={Radius.full} />
        <SkeletonText width={96} height={14} />
      </View>

      {/* Stock Summary Card */}
      <SkeletonCard padding={Spacing.md} gap={14}>
        <View style={styles.rowBetween}>
          <SkeletonText width={96} height={13} />
          <SkeletonBlock width={36} height={36} borderRadius={Radius.md} tone="muted" />
        </View>
        <SkeletonBlock width={136} height={32} borderRadius={Radius.xs} />
        <View style={styles.divider} />
        <View style={styles.rowBetween}>
          <View style={styles.flex1GapXs}>
            <SkeletonText width={74} height={12} />
            <SkeletonBlock width={84} height={20} borderRadius={Radius.xs} />
          </View>
          <View style={styles.verticalDivider} />
          <View style={[styles.flex1GapXs, { paddingLeft: Spacing.sm }]}>
            <SkeletonText width={64} height={12} />
            <SkeletonBlock width={84} height={20} borderRadius={Radius.xs} />
          </View>
        </View>
      </SkeletonCard>

      {/* Purchase & Movement Info Card */}
      <SkeletonCard padding={Spacing.md} gap={12}>
        <SkeletonBlock width={132} height={17} borderRadius={Radius.xs} />
        {[0, 1, 2, 3].map((row) => (
          <View key={row} style={styles.rowBetween}>
            <SkeletonText width="36%" height={13} />
            <SkeletonText width="44%" height={13} />
          </View>
        ))}
      </SkeletonCard>
    </View>
  );
}

/* ─── 3. Expense Details Skeleton ──────────────────────────────────────────── */

export function ExpenseDetailsSkeleton() {
  return (
    <View style={styles.detailContent}>
      {/* Hero Amount Card */}
      <SkeletonCard padding={Spacing.lg} gap={12}>
        <View style={styles.rowBetween}>
          <SkeletonBlock width={76} height={22} borderRadius={Radius.full} tone="muted" />
          <SkeletonBlock width={84} height={24} borderRadius={Radius.full} />
        </View>
        <SkeletonBlock width={156} height={34} borderRadius={Radius.xs} />
        <SkeletonBlock width="72%" height={18} borderRadius={Radius.xs} />
      </SkeletonCard>

      {/* Details Card */}
      <SkeletonCard padding={Spacing.md} gap={14}>
        {[0, 1, 2, 3].map((row) => (
          <View key={row} style={styles.rowCenterGapMd}>
            <SkeletonBlock width={36} height={36} borderRadius={Radius.md} tone="muted" />
            <View style={styles.flex1GapXs}>
              <SkeletonText width="30%" height={11} />
              <SkeletonText width="62%" height={14} />
            </View>
          </View>
        ))}
      </SkeletonCard>
    </View>
  );
}

/* ─── 4. Smart Search Results Skeleton ─────────────────────────────────────── */

export function SearchResultsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View style={styles.listContent}>
      <View style={[styles.rowBetween, { paddingTop: Spacing.xs, paddingHorizontal: Spacing.xs }]}>
        <SkeletonText width={72} height={12} />
        <SkeletonText width={58} height={11} />
      </View>
      {Array.from({ length: count }).map((_, idx) => (
        <SkeletonCard key={idx} padding={14} gap={0}>
          <View style={styles.rowCenterGapMd}>
            <SkeletonBlock width={36} height={36} borderRadius={Radius.md} tone="muted" />
            <View style={styles.flex1GapXs}>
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

export function AttendanceBreakdownSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <View>
      {Array.from({ length: rows }).map((_, idx) => (
        <View
          key={idx}
          style={[
            styles.rowBetween,
            {
              paddingHorizontal: Spacing.md,
              paddingVertical: Spacing.sm + 2,
              borderBottomWidth: 1,
              borderBottomColor: Colors.light.borderSubtle,
            },
          ]}
        >
          <View style={styles.flex1GapXs}>
            <SkeletonText width="56%" height={14} />
            <SkeletonText width="38%" height={11} />
          </View>
          <SkeletonBlock width={68} height={15} borderRadius={Radius.xs} />
        </View>
      ))}
      <View
        style={[
          styles.rowBetween,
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

export function PdfReportPreviewSkeleton() {
  return (
    <View style={styles.pdfPreviewWrap}>
      {/* Document page sheet */}
      <SkeletonCard padding={Spacing.md} gap={Spacing.md} style={styles.pdfPageCard}>
        {/* Report header */}
        <View style={styles.rowBetween}>
          <View style={styles.flex1GapXs}>
            <SkeletonBlock width="62%" height={20} borderRadius={Radius.xs} />
            <SkeletonText width="44%" height={12} />
          </View>
          <SkeletonBlock width={64} height={24} borderRadius={Radius.sm} tone="muted" />
        </View>
        <View style={styles.divider} />

        {/* Summary strip */}
        <View style={styles.rowBetween}>
          {[0, 1, 2].map((idx) => (
            <View key={idx} style={styles.flex1GapXs}>
              <SkeletonText width="64%" height={10} />
              <SkeletonBlock width="84%" height={17} borderRadius={Radius.xs} />
            </View>
          ))}
        </View>

        {/* Table header + rows */}
        <View style={styles.pdfTableSkeleton}>
          <View style={[styles.rowBetween, { paddingVertical: 8, paddingHorizontal: Spacing.sm, backgroundColor: Colors.light.surfaceMuted }]}>
            <SkeletonText width="26%" height={11} />
            <SkeletonText width="32%" height={11} />
            <SkeletonText width="20%" height={11} />
          </View>
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <View
              key={row}
              style={[
                styles.rowBetween,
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
      <View style={[styles.rowBetween, { paddingHorizontal: Spacing.xs }]}>
        <SkeletonBlock width={104} height={36} borderRadius={Radius.md} tone="muted" />
        <SkeletonBlock width={120} height={36} borderRadius={Radius.md} tone="muted" />
      </View>
    </View>
  );
}

/* ─── 5. Notifications Skeleton ────────────────────────────────────────────── */

export function NotificationsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <View style={styles.detailContent}>
      {Array.from({ length: count }).map((_, idx) => (
        <SkeletonCard key={idx} padding={Spacing.md} gap={0}>
          <View style={styles.rowCenterGapMd}>
            <SkeletonCircle size={42} tone="muted" />
            <View style={styles.flex1GapXs}>
              <View style={styles.rowBetween}>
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

/* ─── 6. Form Skeletons (Edit & Deferred Add) ───────────────────────────────── */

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
      <View style={[styles.rowCenterGapSm, { paddingVertical: 8 }]}>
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
      <View style={styles.rowBetween}>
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
        <View style={styles.rowCenterGapSm}>
          <SkeletonBlock width={82} height={36} borderRadius={Radius.sm} tone="muted" />
          <SkeletonBlock width={76} height={36} borderRadius={Radius.sm} tone="muted" />
          <SkeletonBlock width={90} height={36} borderRadius={Radius.sm} tone="muted" />
        </View>
      </View>
      <View style={styles.rowBetween}>
        <View style={{ flex: 1 }}>
          <FormFieldSkeleton labelWidth={72} />
        </View>
        <View style={{ flex: 1 }}>
          <FormFieldSkeleton labelWidth={56} />
        </View>
      </View>
      <FormFieldSkeleton labelWidth={92} />
      <SkeletonCard padding={Spacing.md} gap={8}>
        <View style={styles.rowBetween}>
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
        <View style={styles.rowCenterGapSm}>
          <SkeletonBlock width={88} height={36} borderRadius={Radius.sm} tone="muted" />
          <SkeletonBlock width={78} height={36} borderRadius={Radius.sm} tone="muted" />
          <SkeletonBlock width={84} height={36} borderRadius={Radius.sm} tone="muted" />
        </View>
      </View>
      <View style={styles.rowBetween}>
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
  tabContent: {
    gap: Spacing.md,
  },
  detailContent: {
    padding: Spacing.md,
    gap: Spacing.md,
  },
  listContent: {
    padding: Spacing.md,
    gap: 10,
  },
  formContent: {
    padding: Spacing.md,
    gap: Spacing.md,
  },
  profileHeader: {
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
  },
  rateGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  rateTile: {
    width: '48%',
    padding: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderSubtle,
    gap: 6,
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
