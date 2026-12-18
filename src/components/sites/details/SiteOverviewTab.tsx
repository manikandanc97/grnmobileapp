import React from 'react';
import { View, Pressable } from 'react-native';
import { router } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { AppIcon } from '@/components/ui/AppIcon';
import { ButtonTokens, IconSizes, Radius } from '@/constants/theme';
import { SiteItem } from '@/types/dashboard';
import { BudgetSummary, formatCurrency, getFinancialToneClass } from '@/lib/finance';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';
import { SiteCoverPhoto } from '@/components/sites/SiteCoverPhoto';
import { SiteSpendingChart } from '@/components/sites/SiteSpendingChart';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Money } from '@/components/ui/Money';
import { SkeletonBlock } from '@/components/ui/LoadingSkeleton';
import { SiteSpendingChartSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';

interface SiteOverviewTabProps {
  site: SiteItem;
  budgetSummary: BudgetSummary | null | undefined;
  budgetLoading: boolean;
  uploadingCover: boolean;
  isUpdatingStatus: boolean;
  onReopenSite: () => void;
  onOpenPhotoPreview: () => void;
  onOpenPhotoSheet: () => void;
  onSelectTab: (tab: 'overview' | 'accounts' | 'labor') => void;
}

interface InfoRowProps {
  icon: React.ReactNode;
  label: string;
  isLast?: boolean;
  children: React.ReactNode;
}

function InfoRow({ icon, label, isLast = false, children }: InfoRowProps) {
  return (
    <View
      className={cn(
        'flex-row items-center py-sm',
        !isLast && 'border-b border-border-subtle',
      )}
    >
      <View className="w-28 flex-row items-center gap-sm">
        {icon}
        <Text className="text-secondary font-semibold text-foreground-secondary">{label}</Text>
      </View>
      <Text className="w-3.5 text-center font-semibold text-foreground-secondary">:</Text>
      <View className="flex-1 items-start">{children}</View>
    </View>
  );
}

export function SiteOverviewTab({
  site,
  budgetSummary,
  budgetLoading,
  uploadingCover,
  isUpdatingStatus,
  onReopenSite,
  onOpenPhotoPreview,
  onOpenPhotoSheet,
  onSelectTab,
}: SiteOverviewTabProps) {
  return (
    <>
      {site.status === 'Completed' ? (
        <View className="flex-row items-center justify-between bg-success-bg rounded-card p-card mb-md border border-success-bg gap-sm">
          <View className="flex-row items-center gap-sm flex-1">
            <View className="w-9 h-9 rounded-lg bg-success-bg items-center justify-center">
              <AppIcon name="success" size={IconSizes.md} tone="success" />
            </View>
            <View className="flex-1">
              <Text className="text-body font-bold text-success">Project Completed</Text>
              <Text className="text-caption text-success mt-0.5">
                This site is finished and closed from active operations.
              </Text>
            </View>
          </View>
          <Pressable
            className="flex-row items-center gap-xs bg-surface border border-success px-sm py-xs rounded-md active:opacity-pressed"
            onPress={onReopenSite}
            disabled={isUpdatingStatus}
          >
            <AppIcon name="reopen" size={ButtonTokens.compactIconSize} tone="success" />
            <Text className="text-caption font-semibold text-success">Reopen</Text>
          </Pressable>
        </View>
      ) : null}

      <SiteCoverPhoto
        variant="overview"
        coverImagePath={site.coverImagePath}
        fallbackUrl={site.imageUrl}
        uploading={uploadingCover}
        disabled={uploadingCover}
        onPressAction={onOpenPhotoSheet}
        onPressPreview={onOpenPhotoPreview}
        className="mb-sm"
      />

      <Card className="px-md py-xs mb-sm gap-0">
        <InfoRow icon={<AppIcon name="location" size={IconSizes.sm} tone="brand" />} label="Location">
          <Text className="text-secondary font-bold text-foreground" numberOfLines={1}>
            {site.location || 'N/A'}
          </Text>
        </InfoRow>

        <InfoRow icon={<AppIcon name="calendar" size={IconSizes.sm} tone="brand" />} label="Start Date">
          <Text className="text-secondary font-bold text-foreground">
            {site.startDate || 'Not set'}
          </Text>
        </InfoRow>

        <InfoRow icon={<AppIcon name="calendar" size={IconSizes.sm} tone="brand" />} label="Expected End">
          <Text className="text-secondary font-bold text-foreground">
            {site.expectedCompletion || 'Not set'}
          </Text>
        </InfoRow>

        <InfoRow icon={<AppIcon name="success" size={IconSizes.sm} tone="brand" />} label="Status" isLast>
          <StatusBadge status={site.status} />
        </InfoRow>
      </Card>

      {(budgetSummary || budgetLoading) && (
        <View className="mb-sm">
          <SectionHeader
            title="Project Budget"
            className="mb-sm"
            rightElement={
              <HelpInfoButton
                helpId="site.overview_budget"
                calculation={
                  budgetSummary
                    ? ({
                        heading: 'Site Budget & Cost Breakdown',
                        formula: 'Remaining = Total Budget − Total Spent',
                        rows: [
                          { label: 'Total Budget', value: formatCurrency(budgetSummary.totalBudget) },
                          {
                            label: 'Materials',
                            value: formatCurrency(budgetSummary.materialCost),
                            operator: '−',
                          },
                          {
                            label: 'Labour',
                            value: formatCurrency(budgetSummary.laborCost),
                            operator: '−',
                          },
                          {
                            label: 'Expenses',
                            value: formatCurrency(budgetSummary.expenseCost),
                            operator: '−',
                          },
                          {
                            label: 'Remaining',
                            value: formatCurrency(budgetSummary.remainingBudget),
                            operator: '=',
                            isResult: true,
                          },
                        ],
                        note: `${budgetSummary.usagePercent.toFixed(1)}% used • Status: ${budgetSummary.status}`,
                      } satisfies HelpCalculationData)
                    : null
                }
                accessibilityLabel="Help for Project Budget"
              />
            }
          />
          <Card className="p-smd gap-0">
            <View className="flex-row justify-between mb-sm">
              <View className="flex-1">
                <Text className="text-caption font-semibold text-foreground-secondary mb-xs">
                  Total Budget
                </Text>
                {budgetSummary ? (
                  <Money
                    amount={budgetSummary.totalBudget}
                    className="text-section-title font-bold text-foreground"
                  />
                ) : (
                  <Text className="text-section-title font-bold text-foreground">—</Text>
                )}
              </View>
              <View className="flex-1 items-end">
                <Text className="text-caption font-semibold text-foreground-secondary mb-xs">
                  Remaining
                </Text>
                {budgetLoading ? (
                  <SkeletonBlock width={112} height={22} borderRadius={Radius.xs} />
                ) : !budgetSummary ? (
                  <Text className="text-section-title font-bold text-success">—</Text>
                ) : (
                  <Money
                    amount={budgetSummary.remainingBudget}
                    className={`text-section-title font-bold ${getFinancialToneClass('balance', budgetSummary.remainingBudget)}`}
                  />
                )}
              </View>
            </View>
            {budgetLoading || !budgetSummary ? (
              <SiteSpendingChartSkeleton />
            ) : (
              <SiteSpendingChart
                materialCost={budgetSummary.materialCost}
                laborCost={budgetSummary.laborCost}
                expenseCost={budgetSummary.expenseCost}
                onSelect={onSelectTab}
              />
            )}
          </Card>
        </View>
      )}

      <View className="mt-sm">
        <Button
          title="View Full Report"
          onPress={() =>
            safePush(router, { pathname: '/(app)/(tabs)/reports', params: { siteId: site.id } })
          }
          trailingIcon={<AppIcon name="navigateForward" size={IconSizes.sm} tone="onPrimary" />}
        />
      </View>
    </>
  );
}
