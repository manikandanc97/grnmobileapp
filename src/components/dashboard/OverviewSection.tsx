import React, { useState, useMemo } from 'react';
import { View, Text, StyleSheet, Pressable, Modal } from 'react-native';
import {
  Users,
  Boxes,
  Building2,
  ReceiptIndianRupee,
  ChevronRight,
  ChevronDown,
  Calendar,
  Check,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DashboardMetrics, DashboardPeriod } from '@/services/dashboard';
import { formatCurrency } from '@/lib/finance';
import { DonutChart } from '@/components/ui/DonutChart';
import { Colors, Spacing, Radius, Typography, Shadows, TouchTargets } from '@/constants/theme';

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
  Colors.light.brandSecondary,
  Colors.light.textSecondary,
];

export function OverviewSection({
  metricsData,
  period,
  onPeriodChange,
  onCardPress,
  onViewAllOverview,
}: Props) {
  const [periodModalVisible, setPeriodModalVisible] = useState(false);
  const insets = useSafeAreaInsets();

  const currentPeriodLabel =
    PERIOD_OPTIONS.find((p) => p.key === period)?.label || 'This Month';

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
      <Modal
        visible={periodModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPeriodModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismiss} onPress={() => setPeriodModalVisible(false)} />
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Period</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close period selector"
                onPress={() => setPeriodModalVisible(false)}
                style={styles.closeBtn}
              >
                <X size={20} color={Colors.light.textSecondary} />
              </Pressable>
            </View>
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
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    gap: Spacing.sm + 4,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heading: {
    ...Typography.pageTitle,
    fontSize: 22,
    color: Colors.light.text,
  },
  periodSelect: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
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
    gap: 10,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  card: {
    flex: 1,
    borderRadius: Radius.lg,
    padding: 14,
    borderWidth: 1,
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
    borderLeftColor: Colors.light.brandSecondary,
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
    ...Typography.sectionTitle,
    fontSize: 19,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 2,
  },
  cardSub: {
    ...Typography.caption,
    fontSize: 11,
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'flex-end',
  },
  modalDismiss: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    marginBottom: Spacing.sm,
  },
  modalTitle: {
    ...Typography.sectionTitle,
    color: Colors.light.text,
  },
  closeBtn: {
    width: TouchTargets.min,
    height: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: Radius.md,
    marginBottom: 4,
  },
  optionRowActive: {
    backgroundColor: Colors.light.brandBg,
  },
  optionName: {
    ...Typography.cardTitle,
    fontSize: 15,
    color: Colors.light.text,
  },
  optionNameActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
});
