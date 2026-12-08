import React, { useState, useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import {
  Users,
  Boxes,
  Building2,
  ReceiptIndianRupee,
  ChevronRight,
  ChevronDown,
  Calendar,
  Check,
} from 'lucide-react-native';
import { DashboardMetrics, DashboardPeriod } from '@/services/dashboard';
import { formatCurrency } from '@/lib/finance';
import { DonutChart } from '@/components/ui/DonutChart';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { CardTokens, Colors, LayoutTokens, Spacing, Radius, Typography, Shadows, TouchTargets } from '@/constants/theme';

export type DashboardCardTarget = 'labor' | 'materials' | 'sites' | 'expenses';

interface Props {
  metricsData?: DashboardMetrics | null;
  period: DashboardPeriod;
  onPeriodChange: (period: DashboardPeriod) => void;
  onCardPress?: (target: DashboardCardTarget) => void;
  onViewAllOverview?: () => void;
}

const PERIOD_OPTIONS: { key: DashboardPeriod; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'all', label: 'All Time' },
];

const CHART_PALETTE = [
  Colors.light.brand,
  Colors.light.accent,
  Colors.light.success,
  Colors.light.textSecondary,
  Colors.light.borderStrong,
];

export function OverviewSection({
  metricsData,
  period,
  onPeriodChange,
  onCardPress,
  onViewAllOverview,
}: Props) {
  const [periodModalVisible, setPeriodModalVisible] = useState(false);

  const currentPeriodLabel =
    PERIOD_OPTIONS.find((p) => p.key === period)?.label || 'All Time';

  const { siteSlices, totalSiteCost } = useMemo(() => {
    const breakdown = metricsData?.siteBreakdown || [];
    const slices = breakdown.slice(0, 2).map((item, idx) => ({
      label: item.siteName,
      value: item.totalCost,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
      formattedValue: formatCurrency(item.totalCost),
    }));

    const otherTotal = breakdown
      .slice(2)
      .reduce((sum, item) => sum + item.totalCost, 0);
    if (otherTotal > 0) {
      slices.push({
        label: 'Others',
        value: otherTotal,
        color: CHART_PALETTE[4],
        formattedValue: formatCurrency(otherTotal),
      });
    }

    const total = breakdown.reduce((sum, s) => sum + s.totalCost, 0);
    return { siteSlices: slices, totalSiteCost: total };
  }, [metricsData?.siteBreakdown]);

  return (
    <View style={styles.container}>
      {/* Title + Period Select */}
      <View style={styles.topRow}>
        <Text style={styles.heading}>Dashboard</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Select period, currently ${currentPeriodLabel}`}
          onPress={() => setPeriodModalVisible(true)}
          style={({ pressed }) => [styles.periodSelect, pressed && styles.pressed]}
        >
          <Calendar size={14} color={Colors.light.brand} />
          <Text style={styles.periodSelectText}>{currentPeriodLabel}</Text>
          <ChevronDown size={15} color={Colors.light.brand} />
        </Pressable>
      </View>

      {/* 2x2 Summary Grid */}
      <View style={styles.grid}>
        <View style={styles.gridRow}>
          {/* Labour */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Labour module"
            onPress={() => onCardPress?.('labor')}
            style={({ pressed }) => [styles.card, styles.cardBrandTint, pressed && styles.pressed]}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.iconPill, { backgroundColor: Colors.light.brandBg }]}>
                <Users size={16} color={Colors.light.brand} />
              </View>
              <Text style={styles.cardTitle}>Labour</Text>
            </View>
            <Text style={styles.cardValue} numberOfLines={1} adjustsFontSizeToFit>
              {metricsData ? formatCurrency(metricsData.laborCost) : '—'}
            </Text>
            <Text style={styles.cardSub} numberOfLines={1}>
              {metricsData
                ? `${metricsData.laborWorkerDays} worker-days • ${metricsData.totalActiveLabor} today`
                : 'Loading...'}
            </Text>
          </Pressable>

          {/* Materials */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Materials module"
            onPress={() => onCardPress?.('materials')}
            style={({ pressed }) => [styles.card, styles.cardSuccessTint, pressed && styles.pressed]}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.iconPill, { backgroundColor: Colors.light.successBg }]}>
                <Boxes size={16} color={Colors.light.success} />
              </View>
              <Text style={styles.cardTitle}>Materials</Text>
            </View>
            <Text style={styles.cardValue} numberOfLines={1} adjustsFontSizeToFit>
              {metricsData ? formatCurrency(metricsData.materialCost) : '—'}
            </Text>
            <Text style={styles.cardSub} numberOfLines={1}>
              Purchase cost
            </Text>
          </Pressable>
        </View>

        <View style={styles.gridRow}>
          {/* Sites */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sites module"
            onPress={() => onCardPress?.('sites')}
            style={({ pressed }) => [styles.card, styles.cardMutedTint, pressed && styles.pressed]}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.iconPill, { backgroundColor: Colors.light.brandBg }]}>
                <Building2 size={16} color={Colors.light.brand} />
              </View>
              <Text style={styles.cardTitle}>Sites</Text>
            </View>
            <Text style={styles.cardValue} numberOfLines={1} adjustsFontSizeToFit>
              {metricsData ? `${metricsData.activeSites} Active` : '—'}
            </Text>
            <Text style={styles.cardSub} numberOfLines={1}>
              {metricsData ? `${metricsData.totalProjects} total projects` : 'Loading...'}
            </Text>
          </Pressable>

          {/* Expenses */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Expenses module"
            onPress={() => onCardPress?.('expenses')}
            style={({ pressed }) => [styles.card, styles.cardAccentTint, pressed && styles.pressed]}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.iconPill, { backgroundColor: Colors.light.accentBg }]}>
                <ReceiptIndianRupee size={16} color={Colors.light.accentInk} />
              </View>
              <Text style={styles.cardTitle}>Expenses</Text>
            </View>
            <Text style={styles.cardValue} numberOfLines={1} adjustsFontSizeToFit>
              {metricsData ? formatCurrency(metricsData.thisMonthExpenses) : '—'}
            </Text>
            <Text style={styles.cardSub} numberOfLines={1}>
              Other site expenses
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Site-wise Cost Distribution */}
      <View style={styles.overviewCard}>
        <View style={styles.overviewHeader}>
          <Text style={styles.overviewTitle}>Site-wise Overview</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View all site reports"
            onPress={onViewAllOverview}
            style={({ pressed }) => [styles.viewAllBtn, pressed && styles.pressed]}
          >
            <Text style={styles.viewAllText}>View All</Text>
            <ChevronRight size={14} color={Colors.light.brand} />
          </Pressable>
        </View>

        {siteSlices.length > 0 ? (
          <View style={styles.chartWrap}>
            <DonutChart
              data={siteSlices}
              totalValue={totalSiteCost}
              centerValue={formatCurrency(totalSiteCost)}
              centerLabel="Total Cost"
              size={132}
              strokeWidth={14}
              showLegend={true}
            />
          </View>
        ) : (
          <Text style={styles.emptyChartText}>
            No site cost records found for this period.
          </Text>
        )}
      </View>

      {/* Period Select Modal */}
      <BottomSheetModal
        visible={periodModalVisible}
        title="Select Period"
        onClose={() => setPeriodModalVisible(false)}
        closeAccessibilityLabel="Close period selector"
      >
        {PERIOD_OPTIONS.map((opt) => {
          const active = opt.key === period;
          return (
            <Pressable
              key={opt.key}
              accessibilityRole="button"
              onPress={() => {
                onPeriodChange(opt.key);
                setPeriodModalVisible(false);
              }}
              style={({ pressed }) => [
                styles.optionRow,
                active && styles.optionRowActive,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.optionName, active && styles.optionNameActive]}>
                {opt.label}
              </Text>
              {active && <Check size={18} color={Colors.light.brand} />}
            </Pressable>
          );
        })}
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.md,
    gap: Spacing.smd,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heading: {
    ...Typography.pageTitle,
    color: Colors.light.text,
  },
  periodSelect: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.smd,
    paddingVertical: Spacing.sm,
    minHeight: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    ...Shadows.sm,
  },
  periodSelectText: {
    ...Typography.caption,
    color: Colors.light.text,
    fontWeight: '700',
  },
  grid: {
    gap: Spacing.smd,
  },
  gridRow: {
    flexDirection: 'row',
    gap: Spacing.smd,
  },
  card: {
    flex: 1,
    borderRadius: CardTokens.borderRadius,
    padding: CardTokens.padding,
    borderWidth: CardTokens.borderWidth,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    gap: 6,
    ...Shadows.sm,
  },
  cardBrandTint: {
    borderLeftWidth: 3,
    borderLeftColor: Colors.light.brand,
  },
  cardSuccessTint: {
    borderLeftWidth: 3,
    borderLeftColor: Colors.light.success,
  },
  cardMutedTint: {
    borderLeftWidth: 3,
    borderLeftColor: Colors.light.borderStrong,
  },
  cardAccentTint: {
    borderLeftWidth: 3,
    borderLeftColor: Colors.light.accent,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconPill: {
    width: 28,
    height: 28,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
  },
  cardValue: {
    ...Typography.financialLarge,
    color: Colors.light.text,
    marginTop: 2,
  },
  cardSub: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  overviewCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    ...Shadows.sm,
    gap: Spacing.sm,
  },
  overviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  overviewTitle: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  viewAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: TouchTargets.min,
    paddingHorizontal: 6,
  },
  viewAllText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  chartWrap: {
    alignItems: 'center',
    paddingTop: 4,
  },
  emptyChartText: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    paddingVertical: Spacing.md,
  },
  pressed: {
    opacity: 0.8,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: TouchTargets.min,
    paddingVertical: Spacing.smd,
    paddingHorizontal: Spacing.smd,
    borderRadius: Radius.md,
    marginBottom: Spacing.xs,
  },
  optionRowActive: {
    backgroundColor: Colors.light.brandBg,
  },
  optionName: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  optionNameActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
});
