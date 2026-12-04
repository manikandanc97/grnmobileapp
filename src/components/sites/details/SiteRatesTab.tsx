import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Tag, Pencil } from 'lucide-react-native';
import { WORKER_ROLES } from '@/services/siteLabor';
import { MaterialItem } from '@/types/dashboard';
import { SiteLaborDailyRow } from '@/types/database';
import { Button } from '@/components/ui/Button';
import { UiStyles } from '@/constants/uiStyles';
import { Colors, Spacing, Typography, Radius, Shadows } from '@/constants/theme';
import { SiteRatesTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';

interface SiteRatesTabProps {
  siteName: string;
  labor: SiteLaborDailyRow | null | undefined;
  cachedRecentRates: any | null;
  materials: MaterialItem[];
  loading?: boolean;
  onOpenRatesModal: () => void;
}

export function SiteRatesTab({
  siteName,
  labor,
  cachedRecentRates,
  materials,
  loading,
  onOpenRatesModal,
}: SiteRatesTabProps) {
  if (loading) {
    return <SiteRatesTabSkeleton />;
  }
  return (
    <View style={styles.tabContent}>
      <View style={styles.subHeaderCard}>
        <View style={styles.subHeaderRow}>
          <View>
            <Text style={styles.subHeaderTitle}>Labour Wage Rates</Text>
            <Text style={styles.subHeaderSubtitle}>Daily wages configured for {siteName}</Text>
          </View>
          <Button
            title="Update Rates"
            onPress={onOpenRatesModal}
            icon={<Pencil size={15} color={Colors.light.surface} />}
            style={{ height: 38, paddingHorizontal: 12 }}
          />
        </View>

        <View style={styles.rateGrid}>
          {WORKER_ROLES.map((role) => {
            const rate =
              (cachedRecentRates as any)?.[role.rateKey] ??
              (labor as any)?.[role.rateKey] ??
              role.defaultRate;
            return (
              <View key={role.key} style={styles.rateCard}>
                <Text style={styles.rateRole}>{role.label}</Text>
                <Text style={styles.rateAmount}>₹{rate}</Text>
                <Text style={styles.rateUnit}>per shift</Text>
              </View>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Material Unit Purchase Rates</Text>
        {materials.length === 0 ? (
          <View style={styles.emptyCard}>
            <Tag size={36} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>No Material Rates Logged</Text>
            <Text style={styles.emptySub}>
              Materials added to this site with unit prices will show up here as your site rate
              master.
            </Text>
          </View>
        ) : (
          materials.map((mat) => (
            <View key={mat.id} style={styles.rateListItem}>
              <View style={styles.rateListLeft}>
                <Text style={styles.rateListName}>{mat.name}</Text>
                <Text style={styles.rateListCategory}>{mat.category}</Text>
              </View>
              <View style={styles.rateListRight}>
                <Text style={styles.rateListPrice}>₹{mat.unitPrice}</Text>
                <Text style={styles.rateListPerUnit}>per {mat.unit}</Text>
              </View>
            </View>
          ))
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tabContent: {
    gap: Spacing.md,
  },
  subHeaderCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  subHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  subHeaderTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
  },
  subHeaderSubtitle: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  rateGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: Spacing.md,
  },
  rateCard: {
    width: '48%',
    backgroundColor: Colors.light.surfaceMuted,
    padding: 10,
    borderRadius: Radius.md,
    alignItems: 'center',
  },
  rateRole: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  rateAmount: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.brand,
    marginVertical: 4,
  },
  rateUnit: {
    fontSize: 10,
    color: Colors.light.textMuted,
  },
  section: {
    marginBottom: Spacing.md,
  },
  sectionTitle: {
    ...UiStyles.sectionTitle,
  },
  emptyCard: {
    ...UiStyles.card,
    padding: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    ...Typography.body,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: Spacing.sm,
  },
  emptySub: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 260,
  },
  rateListItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    marginBottom: 8,
    ...Shadows.sm,
  },
  rateListLeft: {
    flex: 1,
  },
  rateListName: {
    ...Typography.body,
    fontWeight: '700',
    color: Colors.light.text,
  },
  rateListCategory: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  rateListRight: {
    alignItems: 'flex-end',
  },
  rateListPrice: {
    ...Typography.body,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  rateListPerUnit: {
    fontSize: 10,
    color: Colors.light.textMuted,
  },
});
