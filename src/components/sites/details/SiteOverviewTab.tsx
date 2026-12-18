import React from 'react';
import { View, Pressable, ActivityIndicator } from 'react-native';
import { router } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { AppIcon } from '@/components/ui/AppIcon';
import { ButtonTokens, IconSizes } from '@/constants/theme';
import { SiteItem } from '@/types/dashboard';
import { BudgetSummary, getFinancialToneClass } from '@/lib/finance';
import { SiteCoverImage } from '@/components/sites/SiteCoverImage';
import { SiteSpendingChart } from '@/components/sites/SiteSpendingChart';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Money } from '@/components/ui/Money';
import { SiteSpendingChartSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/hooks/use-theme';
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
  const theme = useTheme();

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

      <View className="rounded-card overflow-hidden border border-border bg-surface mb-sm relative shadow-sm">
        {site.coverImagePath || site.imageUrl ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View site cover photo"
            onPress={onOpenPhotoPreview}
            className="relative w-full h-34"
          >
            <SiteCoverImage
              coverImagePath={site.coverImagePath}
              fallbackUrl={site.imageUrl}
              containerClassName="w-full h-full"
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change site cover photo"
              onPress={(e) => {
                e.stopPropagation();
                onOpenPhotoSheet();
              }}
              className="absolute top-sm right-sm w-9 h-9 rounded-full bg-primary/85 items-center justify-center border border-on-primary/40"
              hitSlop={8}
            >
              <AppIcon name="camera" size={IconSizes.sm} tone="onPrimary" />
            </Pressable>
          </Pressable>
        ) : (
          <View className="flex-row py-smd px-md bg-brand-bg items-center justify-between gap-sm">
            <View className="flex-row items-center gap-sm">
              <View className="w-10 h-10 rounded-md bg-surface items-center justify-center border border-border">
                <AppIcon name="site" size={IconSizes.md} tone="brand" />
              </View>
              <Text className="text-secondary font-bold text-brand">Site Photo</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add site cover photo"
              onPress={onOpenPhotoSheet}
              className="flex-row items-center gap-xs px-smd py-xs rounded-full bg-primary active:opacity-pressed"
            >
              <AppIcon name="camera" size={ButtonTokens.compactIconSize} tone="onPrimary" />
              <Text className="text-caption font-bold text-on-primary">Add Photo</Text>
            </Pressable>
          </View>
        )}
        {uploadingCover && (
          <View className="absolute inset-0 bg-backdrop items-center justify-center gap-sm">
            <ActivityIndicator size="small" color={theme.onPrimary} />
            <Text className="text-secondary font-semibold text-on-primary">Updating photo...</Text>
          </View>
        )}
      </View>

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
          <SectionHeader title="Project Budget" className="mb-sm" />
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
                {budgetLoading || !budgetSummary ? (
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
