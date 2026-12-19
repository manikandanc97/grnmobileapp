import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { Money } from '@/components/ui/Money';
import { DonutChart } from '@/components/ui/DonutChart';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';
import { useTheme } from '@/hooks/use-theme';
import { formatCurrency, getFinancialToneClass, type BudgetSummary } from '@/lib/finance';
import type { SiteAccountSummary } from '@/lib/siteAccounts';
import type { FilteredLedgerSummary } from '@/lib/siteAccountsLedger';
import { cn } from '@/lib/utils';

interface SiteAccountsSummaryCardProps {
  summary: SiteAccountSummary;
  budgetSummary?: BudgetSummary | null;
  isCached?: boolean;
  cachedAt?: string | null;
  onRetry: () => void;
  showOverallHeader: boolean;
  filteredSummary?: FilteredLedgerSummary | null;
}

export function SiteAccountsSummaryCard({
  summary,
  budgetSummary,
  isCached,
  cachedAt,
  onRetry,
  showOverallHeader,
  filteredSummary,
}: SiteAccountsSummaryCardProps) {
  const theme = useTheme();

  const projectBudgetValue = budgetSummary?.totalBudget ?? summary.budget.projectBudget;
  const totalExpenseValue = summary.paymentOut;
  const receivedAmountValue = summary.paymentIn;
  const balanceAmountValue = summary.balance;
  const rawUsagePercent =
    projectBudgetValue > 0 && totalExpenseValue > 0
      ? (totalExpenseValue / projectBudgetValue) * 100
      : 0;
  const isOverBudget = projectBudgetValue > 0 && totalExpenseValue > projectBudgetValue;
  const progressPercent = Math.min(100, Math.max(0, rawUsagePercent));
  const formattedUsagePercent = `${rawUsagePercent.toFixed(1)}%`;
  const progressColor = isOverBudget
    ? theme.error
    : rawUsagePercent >= 80
      ? theme.warning
      : theme.brand;
  const budgetRingData =
    progressPercent <= 0
      ? []
      : progressPercent >= 100
        ? [{ label: 'Used', value: 100, color: progressColor }]
        : [
            { label: 'Used', value: progressPercent, color: progressColor },
            { label: 'Remaining', value: 100 - progressPercent, color: theme.surfaceMuted },
          ];

  return (
    <View pointerEvents="box-none" className="gap-smd">
      {isCached && cachedAt ? (
        <OfflineIndicator lastUpdated={cachedAt} onRetry={onRetry} />
      ) : null}

      <Card pointerEvents="box-none" className="p-0 gap-0 overflow-hidden shadow-none">
        {showOverallHeader && filteredSummary ? (
          <View className="flex-row items-center justify-between px-md py-xs bg-surface-muted border-b border-border-subtle">
            <Text className="text-label font-bold text-foreground-secondary uppercase tracking-wider">
              Overall Site Summary
            </Text>
            <Text className="text-label font-normal text-muted">All site records</Text>
          </View>
        ) : null}

        <View className="flex-row items-center justify-between px-md py-smd border-b border-border-subtle">
          <View className="flex-row items-center gap-xs flex-1 min-w-0">
            <Text className="text-card-title font-bold text-heading">
              Financial Summary
            </Text>
            <HelpInfoButton
              helpId="site.accounts_summary"
              calculation={
                {
                  heading: 'Cash Balance & Budget Used',
                  formula: 'Cash Balance = Received Amount − Total Expense',
                  rows: [
                    { label: 'Received Amount', value: formatCurrency(receivedAmountValue) },
                    {
                      label: 'Total Expense',
                      value: formatCurrency(totalExpenseValue),
                      operator: '−',
                    },
                    {
                      label: 'Cash Balance',
                      value: formatCurrency(balanceAmountValue),
                      operator: '=',
                      isResult: true,
                    },
                  ],
                  note: `Total Budget: ${formatCurrency(projectBudgetValue)} • ${formattedUsagePercent} Budget used • Planned Remaining: ${formatCurrency(summary.budget.remainingBudget)}`,
                } satisfies HelpCalculationData
              }
              accessibilityLabel="Help for Financial Summary"
            />
          </View>
          <View className="w-7 h-7 rounded-sm bg-primary-bg items-center justify-center">
            <AppIcon name="balance" size={IconSizes.sm} tone="brand" />
          </View>
        </View>

        <View className="flex-row border-b border-border-subtle">
          <View className="w-1/2 px-md py-smd gap-xs border-r border-border-subtle min-w-0">
            <Text className="text-caption text-foreground-secondary" numberOfLines={1}>
              Total Budget
            </Text>
            <Money
              amount={projectBudgetValue}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
              className="text-financial-medium text-heading"
            />
            <View className="flex-row items-center gap-xs pt-0.5">
              <DonutChart
                data={budgetRingData}
                totalValue={100}
                size={18}
                strokeWidth={3}
                segmentGap={0}
                emptyColor={theme.surfaceMuted}
                showLegend={false}
                showPercentage={false}
              />
              <Text
                className={cn(
                  'text-label font-semibold tabular-nums flex-1',
                  isOverBudget ? 'text-error' : 'text-foreground-secondary',
                )}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                {formattedUsagePercent} Budget used
              </Text>
            </View>
          </View>

          <View className="w-1/2 px-md py-smd gap-xs bg-primary-bg min-w-0">
            <View className="flex-row items-center justify-between gap-xs">
              <Text className="text-caption text-primary font-semibold flex-1" numberOfLines={1}>
                Cash Balance
              </Text>
              <AppIcon name="balance" size={IconSizes.sm} tone="brand" />
            </View>
            <Money
              amount={balanceAmountValue}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
              className={cn(
                'text-financial-medium',
                getFinancialToneClass('balance', balanceAmountValue),
              )}
            />
            <View className="flex-row items-center pt-0.5 min-h-[18px]">
              <Text
                className={cn(
                  'text-label font-semibold flex-1',
                  balanceAmountValue < 0 ? 'text-error' : 'text-foreground-secondary',
                )}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                {balanceAmountValue < 0 ? 'Balance shortfall' : 'Received − Expenses'}
              </Text>
            </View>
          </View>
        </View>

        <View className="flex-row">
          <View className="w-1/2 px-md py-smd gap-xs border-r border-border-subtle min-w-0">
            <View className="flex-row items-center justify-between gap-xs">
              <Text className="text-caption text-foreground-secondary flex-1" numberOfLines={1}>
                Received Amount
              </Text>
              <AppIcon name="received" size={IconSizes.sm} tone="success" />
            </View>
            <Money
              amount={receivedAmountValue}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
              className={cn(
                'text-financial-medium',
                getFinancialToneClass('received', receivedAmountValue),
              )}
            />
          </View>

          <View className="w-1/2 px-md py-smd gap-xs min-w-0">
            <View className="flex-row items-center justify-between gap-xs">
              <Text className="text-caption text-foreground-secondary flex-1" numberOfLines={1}>
                Total Expense
              </Text>
              <AppIcon name="expenseOutflow" size={IconSizes.sm} tone="error" />
            </View>
            <Money
              amount={totalExpenseValue}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
              className={cn(
                'text-financial-medium',
                getFinancialToneClass('expense', totalExpenseValue),
              )}
            />
          </View>
        </View>
      </Card>
    </View>
  );
}
