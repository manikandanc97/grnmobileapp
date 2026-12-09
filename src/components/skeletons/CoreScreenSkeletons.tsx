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
      {/* Title + Period Select */}
      <View style={styles.dashTopRow}>
        <SkeletonBlock width={118} height={26} borderRadius={Radius.sm} />
        <SkeletonBlock width={116} height={40} borderRadius={Radius.md} />
      </View>

      {/* 2x2 Summary Grid */}
      <View style={styles.dashGrid}>
        <View style={styles.dashGridRow}>
          {[0, 1].map((idx) => (
            <SkeletonCard key={idx} style={styles.dashMetricCard} padding={Spacing.md} gap={6}>
              <View style={styles.rowCenterGapSm}>
                <SkeletonBlock width={28} height={28} borderRadius={Radius.sm} tone="muted" />
                <SkeletonText width={64} height={13} />
              </View>
              <SkeletonBlock width="66%" height={22} borderRadius={Radius.xs} />
              <SkeletonText width="82%" height={12} />
            </SkeletonCard>
          ))}
        </View>
        <View style={styles.dashGridRow}>
          {[2, 3].map((idx) => (
            <SkeletonCard key={idx} style={styles.dashMetricCard} padding={Spacing.md} gap={6}>
              <View style={styles.rowCenterGapSm}>
                <SkeletonBlock width={28} height={28} borderRadius={Radius.sm} tone="muted" />
                <SkeletonText width={64} height={13} />
              </View>
              <SkeletonBlock width="66%" height={22} borderRadius={Radius.xs} />
              <SkeletonText width="82%" height={12} />
            </SkeletonCard>
          ))}
        </View>
      </View>

      {/* Site-wise Overview Donut Card */}
      <SkeletonCard style={styles.dashOverviewCard} padding={Spacing.md} gap={Spacing.sm}>
        <View style={styles.rowBetween}>
          <SkeletonBlock width={144} height={18} borderRadius={Radius.xs} />
          <SkeletonBlock width={68} height={22} borderRadius={Radius.xs} />
        </View>
        <View style={styles.donutSkeletonRow}>
          <View style={styles.donutRingOuter}>
            <SkeletonCircle size={132} tone="muted" />
            <View style={styles.donutRingInner}>
              <SkeletonText width={56} height={14} />
              <SkeletonText width={44} height={10} />
            </View>
          </View>
          <View style={styles.donutLegend}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.rowCenterGapSm}>
                <SkeletonCircle size={10} />
                <View style={styles.flex1GapXs}>
                  <SkeletonText width="74%" height={12} />
                  <SkeletonText width="52%" height={11} />
                </View>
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

export function MaterialsListSkeleton({
  tab = 'stock',
  count = 4,
}: {
  tab?: 'stock' | 'history';
  count?: number;
}) {
  return (
    <View style={styles.listWrap}>
      {Array.from({ length: count }).map((_, idx) =>
        tab === 'stock' ? (
          <SkeletonCard key={idx} padding={Spacing.md} gap={10}>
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
          <SkeletonCard key={idx} padding={Spacing.md} gap={6}>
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
        ),
      )}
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

export function WeeklySalarySkeleton() {
  return (
    <View style={styles.listWrap}>
      {/* Weekly holiday selector card */}
      <SkeletonCard padding={12} gap={10}>
        <SkeletonText width={110} height={13} />
        <View style={styles.rowBetween}>
          {[0, 1, 2, 3, 4, 5, 6].map((d) => (
            <SkeletonBlock key={d} width={38} height={30} borderRadius={Radius.sm} tone="muted" />
          ))}
        </View>
      </SkeletonCard>

      {/* Masonry Weekly Attendance & Salary Table */}
      <SkeletonCard padding={Spacing.md} gap={10}>
        <SkeletonBlock width="72%" height={17} borderRadius={Radius.xs} />
        <View style={styles.rowBetween}>
          <SkeletonText width="22%" height={12} />
          <SkeletonText width="14%" height={12} />
          <SkeletonText width="14%" height={12} />
          <SkeletonText width="14%" height={12} />
          <SkeletonText width="20%" height={12} />
        </View>
        <View style={styles.divider} />
        {[0, 1, 2, 3, 4, 5, 6].map((row) => (
          <View key={row} style={styles.rowBetween}>
            <View style={{ width: '22%', gap: 3 }}>
              <SkeletonText width="78%" height={12} />
              <SkeletonText width="64%" height={10} />
            </View>
            <SkeletonText width="12%" height={13} />
            <SkeletonText width="12%" height={13} />
            <SkeletonText width="12%" height={13} />
            <SkeletonText width="20%" height={13} />
          </View>
        ))}
        <View style={styles.divider} />
        <View style={styles.rowBetween}>
          <SkeletonText width="36%" height={13} />
          <SkeletonBlock width="34%" height={15} borderRadius={Radius.xs} />
        </View>
      </SkeletonCard>

      {/* Other Trade Summary Card */}
      <SkeletonCard padding={Spacing.md} gap={10}>
        <SkeletonBlock width="42%" height={17} borderRadius={Radius.xs} />
        {[0, 1, 2].map((row) => (
          <View key={row} style={styles.rowBetween}>
            <SkeletonText width="40%" height={13} />
            <SkeletonText width="24%" height={13} />
          </View>
        ))}
      </SkeletonCard>

      {/* Total Salary Summary card */}
      <SkeletonCard padding={Spacing.md} gap={12}>
        <View style={styles.rowBetween}>
          <View style={styles.flex1GapXs}>
            <SkeletonText width={104} height={12} />
            <SkeletonBlock width={140} height={26} borderRadius={Radius.xs} />
          </View>
          <SkeletonBlock width={88} height={36} borderRadius={Radius.md} tone="muted" />
        </View>
      </SkeletonCard>
    </View>
  );
}

/* ─── 6. Expenses List Skeleton ────────────────────────────────────────────── */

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
        <SkeletonCard key={idx} padding={Spacing.md} gap={10}>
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
      ))}
    </View>
  );
}

/* ─── 7. Cash Book Skeleton ────────────────────────────────────────────────── */

export function CashBookSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View style={styles.listWrap}>
      {/* CashBookSummaryCard */}
      <SkeletonCard padding={Spacing.md} gap={14}>
        <View style={styles.rowCenterGapMd}>
          <SkeletonBlock width={46} height={46} borderRadius={Radius.md} tone="muted" />
          <View style={styles.flex1GapXs}>
            <SkeletonText width={98} height={11} />
            <SkeletonBlock width={156} height={28} borderRadius={Radius.xs} />
          </View>
        </View>
        <View style={styles.divider} />
        <View style={styles.rowBetween}>
          <View style={styles.rowCenterGapSm}>
            <SkeletonBlock width={32} height={32} borderRadius={Radius.sm} tone="muted" />
            <View style={{ gap: 4 }}>
              <SkeletonText width={72} height={11} />
              <SkeletonBlock width={84} height={17} borderRadius={Radius.xs} />
            </View>
          </View>
          <View style={styles.verticalDivider} />
          <View style={styles.rowCenterGapSm}>
            <SkeletonBlock width={32} height={32} borderRadius={Radius.sm} tone="muted" />
            <View style={{ gap: 4 }}>
              <SkeletonText width={78} height={11} />
              <SkeletonBlock width={84} height={17} borderRadius={Radius.xs} />
            </View>
          </View>
        </View>
      </SkeletonCard>

      {/* Date filter & type tabs */}
      <View style={styles.rowBetween}>
        <SkeletonBlock width="44%" height={42} borderRadius={Radius.md} />
        <SkeletonBlock width="44%" height={42} borderRadius={Radius.md} />
      </View>
      <View style={styles.rowBetween}>
        <SkeletonBlock width="31%" height={36} borderRadius={Radius.sm} tone="muted" />
        <SkeletonBlock width="31%" height={36} borderRadius={Radius.sm} tone="muted" />
        <SkeletonBlock width="31%" height={36} borderRadius={Radius.sm} tone="muted" />
      </View>

      {/* Transaction rows */}
      {Array.from({ length: count }).map((_, idx) => (
        <SkeletonCard key={idx} padding={Spacing.md} gap={8}>
          <View style={styles.rowBetween}>
            <SkeletonBlock width={76} height={20} borderRadius={Radius.sm} tone="muted" />
            <SkeletonText width={82} height={12} />
          </View>
          <SkeletonText width="74%" height={15} />
          <View style={styles.rowBetween}>
            <SkeletonBlock width={94} height={19} borderRadius={Radius.xs} />
            <SkeletonBlock width={108} height={22} borderRadius={Radius.full} tone="muted" />
          </View>
        </SkeletonCard>
      ))}
    </View>
  );
}

/* ─── 8. Reports Skeleton ──────────────────────────────────────────────────── */

export function ReportsSkeleton({
  tab = 'site',
}: {
  tab?: 'site' | 'material' | 'labour' | 'expense';
}) {
  if (tab === 'material') {
    return (
      <View style={styles.listWrap}>
        <SkeletonCard padding={Spacing.md} gap={8}>
          <SkeletonBlock width={172} height={17} borderRadius={Radius.xs} />
          <SkeletonBlock width={142} height={28} borderRadius={Radius.xs} />
          <SkeletonText width={196} height={12} />
        </SkeletonCard>

        <SkeletonCard padding={Spacing.md} gap={12}>
          <View style={styles.rowBetween}>
            <SkeletonBlock width={164} height={17} borderRadius={Radius.xs} />
            <SkeletonBlock width={64} height={22} borderRadius={Radius.full} tone="muted" />
          </View>
          {[0, 1, 2, 3].map((row) => (
            <View key={row} style={styles.reportRow}>
              <View style={styles.flex1GapXs}>
                <SkeletonText width="56%" height={14} />
                <SkeletonText width="74%" height={12} />
              </View>
              <SkeletonBlock width={68} height={16} borderRadius={Radius.xs} />
            </View>
          ))}
        </SkeletonCard>
      </View>
    );
  }

  if (tab === 'labour') {
    return (
      <View style={styles.listWrap}>
        <SkeletonCard padding={Spacing.md} gap={12}>
          <SkeletonBlock width={186} height={17} borderRadius={Radius.xs} />
          <View style={styles.rowBetween}>
            <View style={styles.flex1GapXs}>
              <SkeletonText width={104} height={12} />
              <SkeletonBlock width={72} height={26} borderRadius={Radius.xs} />
            </View>
            <View style={[styles.flex1GapXs, { alignItems: 'flex-end' }]}>
              <SkeletonText width={104} height={12} />
              <SkeletonBlock width={116} height={26} borderRadius={Radius.xs} />
            </View>
          </View>
          <SkeletonBlock width="100%" height={44} borderRadius={Radius.md} tone="muted" />
        </SkeletonCard>

        <SkeletonCard padding={Spacing.md} gap={Spacing.md}>
          <SkeletonBlock width={184} height={17} borderRadius={Radius.xs} />
          <View style={styles.donutSkeletonRow}>
            <View style={styles.donutRingOuter}>
              <SkeletonCircle size={136} tone="muted" />
              <View style={styles.donutRingInner}>
                <SkeletonText width={58} height={14} />
                <SkeletonText width={44} height={10} />
              </View>
            </View>
            <View style={styles.donutLegend}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={styles.rowCenterGapSm}>
                  <SkeletonCircle size={10} />
                  <View style={styles.flex1GapXs}>
                    <SkeletonText width="72%" height={12} />
                    <SkeletonText width="56%" height={11} />
                  </View>
                </View>
              ))}
            </View>
          </View>
        </SkeletonCard>
      </View>
    );
  }

  return (
    <View style={styles.listWrap}>
      {/* Cost Distribution / Expense Category Donut Card */}
      <SkeletonCard padding={Spacing.md} gap={Spacing.md}>
        <SkeletonBlock
          width={tab === 'site' ? 148 : 182}
          height={18}
          borderRadius={Radius.xs}
        />
        <View style={styles.donutSkeletonRow}>
          <View style={styles.donutRingOuter}>
            <SkeletonCircle size={tab === 'site' ? 140 : 136} tone="muted" />
            <View style={styles.donutRingInner}>
              <SkeletonText width={60} height={14} />
              <SkeletonText width={48} height={10} />
            </View>
          </View>
          <View style={styles.donutLegend}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.rowCenterGapSm}>
                <SkeletonCircle size={10} />
                <View style={styles.flex1GapXs}>
                  <SkeletonText width="72%" height={12} />
                  <SkeletonText width="56%" height={11} />
                </View>
              </View>
            ))}
          </View>
        </View>
      </SkeletonCard>

      {/* Breakdown Rows Card */}
      <SkeletonCard padding={Spacing.md} gap={12}>
        <View style={styles.rowBetween}>
          <SkeletonBlock width={136} height={18} borderRadius={Radius.xs} />
          {tab === 'site' && (
            <SkeletonBlock width={58} height={22} borderRadius={Radius.full} tone="muted" />
          )}
        </View>
        {[0, 1, 2, 3].map((row) => (
          <View key={row} style={styles.reportRow}>
            <View style={styles.flex1GapXs}>
              <SkeletonText width="58%" height={14} />
              <SkeletonText width="38%" height={12} />
            </View>
            <SkeletonBlock width={82} height={17} borderRadius={Radius.xs} />
          </View>
        ))}
      </SkeletonCard>
    </View>
  );
}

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
  reportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
});
