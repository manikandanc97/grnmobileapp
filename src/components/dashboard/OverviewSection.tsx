import React, { useMemo } from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { SectionAction } from '@/components/ui/SectionAction';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';
import {
  DashboardMetrics,
  computeLifetimeBudgetOverview,
  computeSiteStatusCounts,
} from '@/services/dashboard';
import { SiteRow } from '@/types/database';
import { formatCompactCurrency, formatCurrency } from '@/lib/finance';
import { DonutChart, DonutChartSlice } from '@/components/ui/DonutChart';
import { getSiteStatusColor } from '@/lib/siteStatus';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';

interface Props {
  metricsData?: DashboardMetrics | null;
  rawSites?: readonly SiteRow[];
  onStatusPress?: (status: string) => void;
  onViewAllSites?: () => void;
}

export function OverviewSection({
  metricsData,
  rawSites,
  onStatusPress,
  onViewAllSites,
}: Props) {
  const theme = useTheme();
  const fallbackBudget = useMemo(() => {
    if (metricsData && typeof metricsData.totalBudget === 'number') return null;
    if (!rawSites) return null;
    return computeLifetimeBudgetOverview(rawSites, metricsData?.totalExpense ?? 0);
  }, [metricsData, rawSites]);

  const fallbackStatusCounts = useMemo(() => {
    if (metricsData && Array.isArray(metricsData.statusCounts)) return null;
    if (!rawSites) return null;
    return computeSiteStatusCounts(rawSites);
  }, [metricsData, rawSites]);

  const totalBudget = metricsData?.totalBudget ?? fallbackBudget?.totalBudget ?? 0;
  const totalExpense = metricsData?.totalExpense ?? fallbackBudget?.totalExpense ?? 0;
  const remainingBudget =
    metricsData?.remainingBudget !== undefined
      ? metricsData.remainingBudget
      : (fallbackBudget?.remainingBudget ?? null);
  const utilizationPercent =
    metricsData?.utilizationPercent !== undefined
      ? metricsData.utilizationPercent
      : (fallbackBudget?.utilizationPercent ?? null);
  const isOverBudget = metricsData?.isOverBudget ?? fallbackBudget?.isOverBudget ?? false;
  const budgetCoverage = metricsData?.budgetCoverage ?? fallbackBudget?.budgetCoverage ?? 'none';
  const totalProjects = metricsData?.totalProjects ?? rawSites?.length ?? 0;
  const sitesWithBudgetCount =
    metricsData?.sitesWithBudgetCount ?? fallbackBudget?.sitesWithBudgetCount ?? 0;
  const unbudgetedCount =
    (metricsData?.missingBudgetCount ?? fallbackBudget?.missingBudgetCount ?? 0) +
    (metricsData?.zeroBudgetCount ?? fallbackBudget?.zeroBudgetCount ?? 0);
  const resolvedStatusCounts = useMemo(
    () => metricsData?.statusCounts ?? fallbackStatusCounts ?? [],
    [metricsData?.statusCounts, fallbackStatusCounts],
  );

  const utilizationColor =
    utilizationPercent === null
      ? theme.textMuted
      : utilizationPercent >= 100
        ? theme.error
        : utilizationPercent >= 80
          ? theme.warning
          : theme.brand;

  const utilizationTextClass =
    utilizationPercent === null
      ? 'text-muted'
      : utilizationPercent >= 100
        ? 'text-error'
        : utilizationPercent >= 80
          ? 'text-warning'
          : 'text-brand';

  const utilizationDisplay =
    utilizationPercent !== null
      ? `${utilizationPercent.toFixed(1).replace(/\.0$/, '')}%`
      : '—';

  const progressWidthPercent =
    utilizationPercent !== null ? Math.min(100, Math.max(0, utilizationPercent)) : 0;

  const budgetSubtext = useMemo(() => {
    if (!metricsData) return '—';
    if (totalProjects === 0) return 'No accessible sites';
    if (budgetCoverage === 'none') return 'No site budgets set';
    if (budgetCoverage === 'partial') {
      return `${sitesWithBudgetCount} of ${totalProjects} sites budgeted`;
    }
    return `Across all ${totalProjects} site${totalProjects === 1 ? '' : 's'}`;
  }, [metricsData, totalProjects, budgetCoverage, sitesWithBudgetCount]);

  const remainingDisplay = useMemo(() => {
    if (!metricsData) {
      return { value: '—', sub: '—', isError: false, isMuted: true };
    }
    if (remainingBudget !== null) {
      if (isOverBudget) {
        const overText = `Over by ${formatCompactCurrency(Math.abs(remainingBudget))}`;
        return {
          value: formatCompactCurrency(remainingBudget),
          sub:
            unbudgetedCount > 0
              ? `${overText} • ${unbudgetedCount} unbudgeted`
              : overText,
          isError: true,
          isMuted: false,
        };
      }
      return {
        value: formatCompactCurrency(remainingBudget),
        sub:
          unbudgetedCount > 0
            ? `${unbudgetedCount} site${unbudgetedCount === 1 ? '' : 's'} unbudgeted`
            : 'Budget left',
        isError: false,
        isMuted: false,
      };
    }
    return {
      value: '—',
      sub: 'Budget not set',
      isError: false,
      isMuted: true,
    };
  }, [metricsData, remainingBudget, isOverBudget, unbudgetedCount]);

  const statusSlices: DonutChartSlice[] = useMemo(() => {
    return resolvedStatusCounts
      .filter((item) => item.count > 0)
      .map((item) => ({
        label: item.status,
        value: item.count,
        color: getSiteStatusColor(item.status, theme),
        formattedValue: String(item.count),
      }));
  }, [resolvedStatusCounts, theme]);

  const financialHelpCalculation = useMemo<HelpCalculationData | null>(() => {
    if (!metricsData) return null;
    const rows: HelpCalculationData['rows'] = [
      { label: 'Total Project Budget', value: formatCurrency(totalBudget) },
      { label: 'Total Expense', value: formatCurrency(totalExpense), operator: '−' },
    ];
    if (remainingBudget !== null) {
      rows.push({
        label: 'Remaining Budget',
        value: formatCurrency(remainingBudget),
        operator: '=',
        isResult: true,
      });
    } else {
      rows.push({
        label: 'Remaining Budget',
        value: 'Not set',
        operator: '=',
        isResult: true,
      });
    }
    const unbudgetedNote =
      unbudgetedCount > 0
        ? ` (${unbudgetedCount} site${unbudgetedCount === 1 ? '' : 's'} unbudgeted)`
        : '';
    return {
      heading: 'Combined Budget & Utilization',
      formula: 'Remaining Budget = Total Project Budget − Total Expense',
      rows,
      note:
        utilizationPercent !== null
          ? `Budget Utilization: ${utilizationDisplay} across ${totalProjects} site${totalProjects === 1 ? '' : 's'}${unbudgetedNote}.`
          : 'Set site budgets to view Remaining Budget and Utilization %.',
    };
  }, [
    metricsData,
    totalBudget,
    totalExpense,
    remainingBudget,
    unbudgetedCount,
    utilizationPercent,
    utilizationDisplay,
    totalProjects,
  ]);

  return (
    <View className="px-screen-x pt-md gap-smd">
      {/* Section Heading */}
      <View className="flex-row items-center justify-between gap-sm">
        <View className="flex-row items-center gap-xs flex-1 min-w-0">
          <Text variant="h2">Financial Overview</Text>
          <HelpInfoButton
            helpId="home.financial_overview"
            calculation={financialHelpCalculation}
            accessibilityLabel="Help for Financial Overview"
          />
        </View>
        <View className="px-sm py-xs rounded-full bg-brand-bg border border-border">
          <Text className="text-caption font-semibold text-brand">All Sites • Lifetime</Text>
        </View>
      </View>

      {/* 1. Full-width Total Project Budget Card */}
      <Card className="gap-sm border-l-4 border-l-brand">
        <View className="flex-row items-center gap-sm">
          <View className="w-7 h-7 rounded-sm bg-brand-bg items-center justify-center">
            <AppIcon name="budget" size={IconSizes.sm} tone="brand" />
          </View>
          <View className="flex-1 min-w-0">
            <Text className="text-secondary font-bold text-foreground shrink">Total Project Budget</Text>
            <Text className="text-caption text-foreground-secondary" numberOfLines={1}>
              {budgetSubtext}
            </Text>
          </View>
        </View>

        <Text
          className="text-2xl font-bold tabular-nums text-foreground"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.65}
        >
          {metricsData ? formatCompactCurrency(totalBudget) : '—'}
        </Text>

        <View className="gap-1.5 mt-0.5">
          <View className="flex-row items-center justify-between">
            <Text className="text-caption font-semibold text-foreground-secondary">
              Budget Utilization
            </Text>
            <Text className={cn('text-caption font-bold tabular-nums', utilizationTextClass)}>
              {utilizationDisplay}
            </Text>
          </View>
          <View className="h-2 rounded-full bg-surface-muted overflow-hidden">
            <View
              className="h-full rounded-full"
              style={{
                width: `${progressWidthPercent}%`,
                backgroundColor: utilizationColor,
              }}
            />
          </View>
        </View>
      </Card>

      {/* 2. Two-column Row: Total Expense (left) & Remaining Budget (right) */}
      <View className="flex-row gap-smd">
        <Card className="flex-1 min-w-0 gap-1.5 border-l-4 border-l-accent">
          <View className="flex-row items-center gap-sm">
            <View className="w-7 h-7 rounded-sm bg-accent-bg items-center justify-center">
              <AppIcon name="received" size={IconSizes.sm} tone="accentInk" />
            </View>
            <Text className="text-secondary font-bold text-foreground shrink" numberOfLines={1}>
              Total Expense
            </Text>
          </View>
          <Text
            className="text-financial-large text-foreground mt-0.5"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.65}
          >
            {metricsData ? formatCompactCurrency(totalExpense) : '—'}
          </Text>
          <Text className="text-caption text-foreground-secondary" numberOfLines={1}>
            Lifetime site cost
          </Text>
        </Card>

        <Card
          className={cn(
            'flex-1 min-w-0 gap-1.5 border-l-4',
            remainingDisplay.isError ? 'border-l-error' : 'border-l-success'
          )}
        >
          <View className="flex-row items-center gap-sm">
            <View
              className={cn(
                'w-7 h-7 rounded-sm items-center justify-center',
                remainingDisplay.isError ? 'bg-error-bg' : 'bg-success-bg'
              )}
            >
              <AppIcon
                name="balance"
                size={IconSizes.sm}
                tone={remainingDisplay.isError ? 'error' : 'success'}
              />
            </View>
            <Text className="text-secondary font-bold text-foreground shrink" numberOfLines={1}>
              Remaining Budget
            </Text>
          </View>
          <Text
            className={cn(
              'text-financial-large text-foreground mt-0.5',
              remainingDisplay.isError && 'text-error',
              remainingDisplay.isMuted && 'text-muted'
            )}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.65}
          >
            {remainingDisplay.value}
          </Text>
          <Text
            className={cn(
              'text-caption text-foreground-secondary',
              remainingDisplay.isError && 'text-error'
            )}
            numberOfLines={1}
          >
            {remainingDisplay.sub}
          </Text>
        </Card>
      </View>

      {/* 3. Project Overview — Status Donut Chart */}
      <Card className="gap-sm">
        <View className="flex-row items-center justify-between">
          <Text className="text-card-title text-foreground">Project Overview</Text>
          {onViewAllSites ? (
            <SectionAction
              label="View All"
              accessibilityLabel="View all sites"
              onPress={onViewAllSites}
            />
          ) : null}
        </View>

        {statusSlices.length > 0 ? (
          <View className="pt-xs">
            <DonutChart
              data={statusSlices}
              totalValue={totalProjects}
              centerValue={String(totalProjects)}
              centerLabel={totalProjects === 1 ? 'Total Site' : 'Total Sites'}
              size={128}
              strokeWidth={14}
              showLegend={true}
              showPercentage={false}
              compactLegend={true}
              onSlicePress={(slice) => onStatusPress?.(slice.label)}
            />
          </View>
        ) : (
          <View className="flex-row items-center gap-md py-xs">
            <DonutChart
              data={[]}
              totalValue={0}
              centerValue="0"
              centerLabel="Total Sites"
              size={112}
              strokeWidth={12}
              showLegend={false}
            />
            <Text className="flex-1 text-secondary text-foreground-secondary">
              No sites found yet.
            </Text>
          </View>
        )}
      </Card>
    </View>
  );
}
