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
    <View style={{ gap: 12, paddingTop: Spacing.xs }}>
      {[0, 1, 2].map((idx) => (
        <View key={idx} style={{ gap: 6 }}>
          <View style={styles.rowBetween}>
            <SkeletonText width={88} height={13} />
            <SkeletonText width={74} height={13} />
          </View>
          <SkeletonBlock width="100%" height={8} borderRadius={Radius.full} tone="muted" />
        </View>
      ))}
    </View>
  );
}

export function SiteOverviewTabSkeleton() {
  return (
    <View style={styles.tabContent}>
      {/* Hero Cover Image */}
      <SkeletonImage width="100%" height={180} borderRadius={Radius.lg} />

      {/* Project Info Card */}
      <SkeletonCard padding={Spacing.md} gap={12}>
        <View style={styles.rowBetween}>
          <SkeletonBlock width={84} height={22} borderRadius={Radius.full} tone="muted" />
          <SkeletonText width={96} height={12} />
        </View>
        <View style={styles.rowBetween}>
          <SkeletonText width="48%" height={13} />
          <SkeletonText width="36%" height={13} />
        </View>
      </SkeletonCard>

      {/* Budget & Spending Summary Card */}
      <SkeletonCard padding={Spacing.md} gap={14}>
        <View style={styles.rowBetween}>
          <SkeletonBlock width={132} height={18} borderRadius={Radius.xs} />
          <SkeletonBlock width={64} height={22} borderRadius={Radius.full} tone="muted" />
        </View>
        <View style={styles.rowBetween}>
          <View style={styles.flex1GapXs}>
            <SkeletonText width={78} height={11} />
            <SkeletonBlock width={116} height={22} borderRadius={Radius.xs} />
          </View>
          <View style={[styles.flex1GapXs, { alignItems: 'flex-end' }]}>
            <SkeletonText width={72} height={11} />
            <SkeletonBlock width={116} height={22} borderRadius={Radius.xs} />
          </View>
        </View>
        <SkeletonBlock width="100%" height={8} borderRadius={Radius.full} tone="muted" />
        <SiteSpendingChartSkeleton />
      </SkeletonCard>

      {/* Quick Action Cards */}
      <View style={styles.rowBetween}>
        <SkeletonCard style={{ flex: 1 }} padding={Spacing.md} gap={8}>
          <SkeletonBlock width={36} height={36} borderRadius={Radius.md} tone="muted" />
          <SkeletonText width="74%" height={14} />
          <SkeletonText width="52%" height={12} />
        </SkeletonCard>
        <SkeletonCard style={{ flex: 1 }} padding={Spacing.md} gap={8}>
          <SkeletonBlock width={36} height={36} borderRadius={Radius.md} tone="muted" />
          <SkeletonText width="74%" height={14} />
          <SkeletonText width="52%" height={12} />
        </SkeletonCard>
      </View>
    </View>
  );
}

export function SiteLabourTabSkeleton() {
  return (
    <SkeletonCard padding={Spacing.md} gap={12}>
      <View style={styles.rowBetween}>
        <SkeletonText width="38%" height={13} />
        <SkeletonText width="18%" height={13} />
        <SkeletonText width="24%" height={13} />
      </View>
      <View style={styles.divider} />
      {[0, 1, 2, 3].map((row) => (
        <View key={row} style={styles.rowBetween}>
          <SkeletonText width="40%" height={14} />
          <SkeletonText width="14%" height={14} />
          <SkeletonText width="24%" height={14} />
        </View>
      ))}
      <View style={styles.divider} />
      <View style={styles.rowBetween}>
        <SkeletonBlock width="34%" height={16} borderRadius={Radius.xs} />
        <SkeletonBlock width="28%" height={18} borderRadius={Radius.xs} />
      </View>
      <SkeletonBlock width="100%" height={44} borderRadius={Radius.md} />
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
            <View style={styles.rowCenterGapMd}>
              <SkeletonBlock width={44} height={44} borderRadius={Radius.md} tone="muted" />
              <View style={styles.flex1GapXs}>
                <SkeletonBlock width="58%" height={16} borderRadius={Radius.xs} />
                <SkeletonText width="38%" height={12} />
              </View>
              <SkeletonBlock width={76} height={24} borderRadius={Radius.full} tone="muted" />
            </View>
          </SkeletonCard>
        ) : (
          <SkeletonCard key={idx} padding={Spacing.md} gap={10}>
            <View style={styles.rowBetween}>
              <SkeletonBlock width="54%" height={16} borderRadius={Radius.xs} />
              <SkeletonBlock width={82} height={18} borderRadius={Radius.xs} />
            </View>
            <View style={styles.rowBetween}>
              <SkeletonText width="46%" height={12} />
              <SkeletonText width="30%" height={12} />
            </View>
          </SkeletonCard>
        ),
      )}
    </View>
  );
}

export function SiteRatesTabSkeleton() {
  return (
    <View style={styles.tabContent}>
      <SkeletonCard padding={Spacing.md} gap={12}>
        <View style={styles.rowBetween}>
          <View style={styles.flex1GapXs}>
            <SkeletonBlock width="54%" height={17} borderRadius={Radius.xs} />
            <SkeletonText width="72%" height={12} />
          </View>
          <SkeletonBlock width={108} height={38} borderRadius={Radius.md} tone="muted" />
        </View>
        <View style={styles.rateGrid}>
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <View key={idx} style={styles.rateTile}>
              <SkeletonText width="64%" height={12} />
              <SkeletonBlock width="52%" height={18} borderRadius={Radius.xs} />
              <SkeletonText width="48%" height={10} />
            </View>
          ))}
        </View>
      </SkeletonCard>
      <SkeletonCard padding={Spacing.md} gap={12}>
        <SkeletonBlock width="58%" height={17} borderRadius={Radius.xs} />
        {[0, 1, 2].map((row) => (
          <View key={row} style={styles.rowBetween}>
            <View style={styles.flex1GapXs}>
              <SkeletonText width="52%" height={14} />
              <SkeletonText width="32%" height={11} />
            </View>
            <SkeletonBlock width={72} height={16} borderRadius={Radius.xs} />
          </View>
        ))}
      </SkeletonCard>
    </View>
  );
}

export function SiteDetailsSkeleton({
  activeTab,
  materialSubTab = 'stock',
}: {
  activeTab: 'overview' | 'materials' | 'labor' | 'rates' | 'cost';
  materialSubTab?: 'stock' | 'history';
}) {
  if (activeTab === 'overview') return <SiteOverviewTabSkeleton />;
  if (activeTab === 'labor') return <SiteLabourTabSkeleton />;
  if (activeTab === 'materials') return <SiteMaterialsTabSkeleton subTab={materialSubTab} />;
  if (activeTab === 'rates') return <SiteRatesTabSkeleton />;
  return <SiteCostCashTabSkeleton />;
}

export function SiteCostCashTabSkeleton() {
  return (
    <View style={styles.tabContent}>
      {/* Budget Summary Card */}
      <SkeletonCard padding={Spacing.md} gap={12}>
        <View style={styles.rowBetween}>
          <View style={styles.flex1GapXs}>
            <SkeletonBlock width="52%" height={17} borderRadius={Radius.xs} />
            <SkeletonText width="68%" height={12} />
          </View>
          <SkeletonBlock width={54} height={24} borderRadius={Radius.full} tone="muted" />
        </View>
        <SkeletonBlock width="100%" height={8} borderRadius={Radius.full} tone="muted" />
        <View style={styles.rowBetween}>
          <SkeletonText width="28%" height={13} />
          <SkeletonText width="28%" height={13} />
          <SkeletonText width="28%" height={13} />
        </View>
      </SkeletonCard>

      {/* Petty Cash Book Card */}
      <SkeletonCard padding={Spacing.md} gap={12}>
        <View style={styles.rowBetween}>
          <View style={styles.flex1GapXs}>
            <SkeletonText width={94} height={12} />
            <SkeletonBlock width={132} height={24} borderRadius={Radius.xs} />
          </View>
          <SkeletonBlock width={104} height={38} borderRadius={Radius.md} tone="muted" />
        </View>
        <View style={styles.divider} />
        <View style={styles.rowBetween}>
          <SkeletonText width="42%" height={14} />
          <SkeletonText width="42%" height={14} />
        </View>
      </SkeletonCard>

      {/* Recent Expenses */}
      {[0, 1].map((idx) => (
        <SkeletonCard key={idx} padding={Spacing.md} gap={8}>
          <View style={styles.rowBetween}>
            <SkeletonBlock width="56%" height={15} borderRadius={Radius.xs} />
            <SkeletonBlock width={80} height={17} borderRadius={Radius.xs} />
          </View>
          <SkeletonText width="40%" height={12} />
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

/* ─── 6. Profile Skeleton (only when auth/profile is loading) ───────────────── */

export function ProfileSkeleton() {
  return (
    <View style={styles.detailContent}>
      <View style={styles.profileHeader}>
        <SkeletonCircle size={76} tone="muted" />
        <SkeletonBlock width={148} height={20} borderRadius={Radius.xs} />
        <SkeletonText width={186} height={13} />
        <SkeletonBlock width={132} height={26} borderRadius={Radius.full} tone="muted" />
      </View>
      <SkeletonCard padding={Spacing.md} gap={14}>
        <View style={styles.rowBetween}>
          <SkeletonText width="32%" height={14} />
          <SkeletonText width="44%" height={14} />
        </View>
        <View style={styles.divider} />
        <View style={styles.rowBetween}>
          <SkeletonText width="26%" height={14} />
          <SkeletonText width="52%" height={14} />
        </View>
      </SkeletonCard>
    </View>
  );
}

/* ─── 7. Form Skeletons (Edit & Deferred Add) ───────────────────────────────── */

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
      {/* Cover Photo Card */}
      <View style={{ gap: 6 }}>
        <SkeletonText width={116} height={13} />
        <SkeletonImage width="100%" height={148} borderRadius={Radius.lg} />
      </View>
      <FormFieldSkeleton labelWidth={88} />
      <FormFieldSkeleton labelWidth={76} />
      <FormFieldSkeleton labelWidth={94} />
      <View style={styles.rowBetween}>
        <View style={{ flex: 1 }}>
          <FormFieldSkeleton labelWidth={76} />
        </View>
        <View style={{ flex: 1 }}>
          <FormFieldSkeleton labelWidth={64} />
        </View>
      </View>
      <FormFieldSkeleton labelWidth={86} />
      <FormFieldSkeleton height={88} labelWidth={62} />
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

export function CashBookFormSkeleton() {
  return (
    <View style={styles.formContent}>
      <View style={{ gap: 8 }}>
        <SkeletonText width={118} height={13} />
        <View style={styles.rowBetween}>
          <SkeletonBlock width="48%" height={78} borderRadius={Radius.md} tone="muted" />
          <SkeletonBlock width="48%" height={78} borderRadius={Radius.md} tone="muted" />
        </View>
      </View>
      <FormFieldSkeleton labelWidth={64} />
      <FormFieldSkeleton height={84} labelWidth={92} />
      <FormFieldSkeleton labelWidth={76} />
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
});
