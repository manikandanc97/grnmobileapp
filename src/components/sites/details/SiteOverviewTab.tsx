import React from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { router } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import {
  Building2,
  Camera,
  MapPin,
  Calendar,
  Calendar as CalendarIcon,
  CheckCircle2,
  RotateCcw,
  ArrowRight,
} from 'lucide-react-native';
import { SiteItem } from '@/types/dashboard';
import { BudgetSummary } from '@/lib/finance';
import { SiteCoverImage } from '@/components/sites/SiteCoverImage';
import { SiteSpendingChart } from '@/components/sites/SiteSpendingChart';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Money } from '@/components/ui/Money';
import { SiteSpendingChartSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { Button } from '@/components/ui/Button';
import { UiStyles } from '@/constants/uiStyles';
import { Colors, Spacing, Typography, Radius, Shadows } from '@/constants/theme';

interface SiteOverviewTabProps {
  site: SiteItem;
  budgetSummary: BudgetSummary | null | undefined;
  budgetLoading: boolean;
  uploadingCover: boolean;
  isUpdatingStatus: boolean;
  onReopenSite: () => void;
  onOpenPhotoPreview: () => void;
  onOpenPhotoSheet: () => void;
  onSelectTab: (tab: 'overview' | 'materials' | 'labor' | 'rates' | 'accounts') => void;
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
        <View style={styles.completedBannerCard}>
          <View style={styles.completedBannerLeft}>
            <View style={styles.completedBannerIconWrap}>
              <CheckCircle2 size={20} color={Colors.light.success} />
            </View>
            <View style={styles.completedBannerTextWrap}>
              <Text style={styles.completedBannerTitle}>Project Completed</Text>
              <Text style={styles.completedBannerSub}>
                This site is finished and closed from active operations.
              </Text>
            </View>
          </View>
          <Pressable
            style={styles.reopenButton}
            onPress={onReopenSite}
            disabled={isUpdatingStatus}
          >
            <RotateCcw size={13} color={Colors.light.success} />
            <Text style={styles.reopenButtonText}>Reopen</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.heroBannerCard}>
        {site.coverImagePath || site.imageUrl ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View site cover photo"
            onPress={onOpenPhotoPreview}
            style={styles.heroBannerMediaWrap}
          >
            <SiteCoverImage
              coverImagePath={site.coverImagePath}
              fallbackUrl={site.imageUrl}
              containerStyle={styles.heroBannerImg}
            />
            <View style={styles.heroOverlayBottom}>
              <Text style={styles.heroOverlayTitle} numberOfLines={1}>
                {site.name}
              </Text>
              <Text style={styles.heroOverlaySub} numberOfLines={1}>
                {site.type} Project
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change site cover photo"
              onPress={(e) => {
                e.stopPropagation();
                onOpenPhotoSheet();
              }}
              style={styles.heroCameraBtn}
              hitSlop={8}
            >
              <Camera size={16} color={Colors.light.onPrimary} />
            </Pressable>
          </Pressable>
        ) : (
          <View style={styles.heroBannerPlaceholder}>
            <View style={styles.heroBannerIconCircle}>
              <Building2 size={32} color={Colors.light.brand} strokeWidth={1.8} />
            </View>
            <Text style={styles.heroBannerTitle}>{site.name}</Text>
            <Text style={styles.heroBannerSub}>{site.type} Project</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add site cover photo"
              onPress={onOpenPhotoSheet}
              style={({ pressed }) => [styles.addPhotoChip, pressed && { opacity: 0.78 }]}
            >
              <Camera size={14} color={Colors.light.onPrimary} />
              <Text style={styles.addPhotoChipText}>Add Photo</Text>
            </Pressable>
          </View>
        )}
        {uploadingCover && (
          <View style={styles.heroUploadingOverlay}>
            <ActivityIndicator size="small" color={Colors.light.onPrimary} />
            <Text style={styles.heroUploadingText}>Updating photo...</Text>
          </View>
        )}
      </View>

      <View style={styles.infoKvCard}>
        <View style={styles.infoKvRow}>
          <View style={styles.infoKvLabelWrap}>
            <MapPin size={15} color={Colors.light.brand} />
            <Text style={styles.infoKvLabel}>Location</Text>
          </View>
          <Text style={styles.infoKvColon}>:</Text>
          <Text style={styles.infoKvValue} numberOfLines={1}>
            {site.location || 'N/A'}
          </Text>
        </View>

        <View style={styles.infoKvRow}>
          <View style={styles.infoKvLabelWrap}>
            <Calendar size={15} color={Colors.light.brand} />
            <Text style={styles.infoKvLabel}>Start Date</Text>
          </View>
          <Text style={styles.infoKvColon}>:</Text>
          <Text style={styles.infoKvValue}>{site.startDate || 'Not set'}</Text>
        </View>

        <View style={styles.infoKvRow}>
          <View style={styles.infoKvLabelWrap}>
            <CalendarIcon size={15} color={Colors.light.brand} />
            <Text style={styles.infoKvLabel}>Expected End</Text>
          </View>
          <Text style={styles.infoKvColon}>:</Text>
          <Text style={styles.infoKvValue}>{site.expectedCompletion || 'Not set'}</Text>
        </View>

        <View style={[styles.infoKvRow, { borderBottomWidth: 0 }]}>
          <View style={styles.infoKvLabelWrap}>
            <CheckCircle2 size={15} color={Colors.light.brand} />
            <Text style={styles.infoKvLabel}>Status</Text>
          </View>
          <Text style={styles.infoKvColon}>:</Text>
          <View style={styles.infoKvStatusWrap}>
            <StatusBadge status={site.status} />
          </View>
        </View>
      </View>

      {(budgetSummary || budgetLoading) && (
        <View style={[styles.section, { marginTop: Spacing.sm }]}>
          <View style={[styles.sectionHeaderRow, { marginBottom: Spacing.sm }]}>
            <Text style={styles.sectionTitle}>Project Budget</Text>
          </View>
          <View style={styles.financeCard}>
            <View style={styles.financeTop}>
              <View style={styles.financeMain}>
                <Text style={styles.financeMainLabel}>Total Budget</Text>
                {budgetSummary ? (
                  <Money amount={budgetSummary.totalBudget} style={styles.financeMainValue} />
                ) : (
                  <Text style={styles.financeMainValue}>—</Text>
                )}
              </View>
              <View style={[styles.financeMain, { alignItems: 'flex-end' }]}>
                <Text style={styles.financeMainLabel}>Remaining</Text>
                {budgetLoading || !budgetSummary ? (
                  <Text style={styles.financeMainValueHighlight}>—</Text>
                ) : (
                  <Money
                    amount={budgetSummary.remainingBudget}
                    style={styles.financeMainValueHighlight}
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
          </View>
        </View>
      )}

      <View style={{ marginTop: Spacing.md }}>
        <Button
          title="View Full Report"
          onPress={() =>
            safePush(router, { pathname: '/(app)/reports', params: { siteId: site.id } })
          }
          icon={<ArrowRight size={16} color={Colors.light.onPrimary} />}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  completedBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.successBg,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.successBg,
    gap: Spacing.sm,
  },
  completedBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  completedBannerIconWrap: {
    width: 36,
    height: 36,
    borderRadius: Radius.lg,
    backgroundColor: Colors.light.successBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completedBannerTextWrap: {
    flex: 1,
  },
  completedBannerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.success,
  },
  completedBannerSub: {
    fontSize: 11,
    color: Colors.light.success,
    marginTop: 2,
  },
  reopenButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.success,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
  },
  reopenButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.success,
  },
  heroBannerCard: {
    borderRadius: Radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    marginBottom: Spacing.sm + 4,
    position: 'relative',
    ...Shadows.sm,
  },
  heroBannerMediaWrap: {
    position: 'relative',
    width: '100%',
    aspectRatio: 16 / 9,
  },
  heroBannerImg: {
    width: '100%',
    height: '100%',
  },
  heroOverlayBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    backgroundColor: 'rgba(23, 60, 67, 0.72)',
  },
  heroOverlayTitle: {
    ...Typography.cardTitle,
    color: Colors.light.onPrimary,
    fontWeight: '700',
  },
  heroOverlaySub: {
    ...Typography.caption,
    color: Colors.light.primaryBg,
  },
  heroCameraBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(7, 86, 106, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  heroBannerPlaceholder: {
    paddingVertical: 18,
    backgroundColor: Colors.light.brandBg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
  },
  heroBannerIconCircle: {
    width: 60,
    height: 60,
    borderRadius: Radius.xl,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  heroBannerTitle: {
    ...Typography.cardTitle,
    color: Colors.light.brand,
    fontWeight: '700',
  },
  heroBannerSub: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  addPhotoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.brand,
  },
  addPhotoChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.onPrimary,
  },
  heroUploadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: Colors.light.backdrop,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  heroUploadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.onPrimary,
  },
  infoKvCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: Colors.light.border,
    marginBottom: Spacing.md,
    ...Shadows.sm,
  },
  infoKvRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  infoKvLabelWrap: {
    width: 118,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoKvLabel: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  infoKvColon: {
    width: 14,
    textAlign: 'center',
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  infoKvValue: {
    flex: 1,
    ...Typography.secondary,
    color: Colors.light.text,
    fontWeight: '700',
  },
  infoKvStatusWrap: {
    flex: 1,
    alignItems: 'flex-start',
  },
  section: {
    marginBottom: Spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  sectionTitle: {
    ...UiStyles.sectionTitle,
  },
  financeCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  financeTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
  },
  financeMain: {
    flex: 1,
  },
  financeMainLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontWeight: '600',
    marginBottom: 2,
  },
  financeMainValue: {
    ...Typography.sectionTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  financeMainValueHighlight: {
    ...Typography.sectionTitle,
    fontWeight: '700',
    color: Colors.light.success,
  },
});
