import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Users } from 'lucide-react-native';
import { WORKER_ROLES } from '@/services/siteLabor';
import { getRecordRoleShifts, getLaborShiftSummary } from '@/lib/laborShifts';
import { formatDateHuman } from '@/lib/dateUtils';
import { SiteLaborDailyRow } from '@/types/database';
import { DateSelectorBar } from '@/components/ui/DateSelectorBar';
import { EmptyState } from '@/components/ui/EmptyState';
import { Money } from '@/components/ui/Money';
import { LabourIllustration } from '@/components/labor/LabourIllustration';
import { SiteLabourTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { CardTokens, Colors, Radius, Shadows, Spacing, Typography } from '@/constants/theme';

interface SiteLabourTabProps {
  selectedDate: string;
  labor: SiteLaborDailyRow | null | undefined;
  laborLoading: boolean;
  cachedRecentRates: any | null;
  todayWorkersCount: number;
  todayLaborCost: number;
  onChangeDate: (days: number) => void;
  onOpenDatePicker: () => void;
}

export function SiteLabourTab({
  selectedDate,
  labor,
  laborLoading,
  cachedRecentRates,
  todayWorkersCount,
  todayLaborCost,
  onChangeDate,
  onOpenDatePicker,
}: SiteLabourTabProps) {
  return (
    <View style={styles.tabContent}>
      <DateSelectorBar
        selectedDate={selectedDate}
        onChangeDate={onChangeDate}
        onOpenDatePicker={onOpenDatePicker}
      />

      {laborLoading && !labor ? (
        <SiteLabourTabSkeleton />
      ) : todayWorkersCount === 0 ? (
        <View style={styles.emptySurface}>
          <EmptyState
            icon={<Users size={40} color={Colors.light.textMuted} strokeWidth={2} />}
            title="No attendance recorded"
            description={`No labour attendance recorded for ${formatDateHuman(selectedDate)}.`}
          />
        </View>
      ) : (
        <View style={styles.labourTableCard}>
          <View style={styles.labourTableHeader}>
            <Text style={[styles.labourTh, { flex: 1.5 }]}>Category</Text>
            <Text style={[styles.labourTh, { flex: 0.6, textAlign: 'center' }]}>Count</Text>
            <Text style={[styles.labourTh, { flex: 1, textAlign: 'right' }]}>Amount</Text>
          </View>

          {WORKER_ROLES.map((role) => {
            const count = Number((labor as any)?.[role.countKey] ?? 0);
            if (count === 0) return null;
            const rate =
              (labor as any)?.[role.rateKey] ??
              (cachedRecentRates as any)?.[role.rateKey] ??
              role.defaultRate;
            const amt = getRecordRoleShifts(labor, role.key) * rate;
            return (
              <View key={role.key} style={styles.labourTableRow}>
                <View style={styles.roleCell}>
                  <View style={styles.roleIconWrap}>
                    <LabourIllustration categoryKey={role.key} size={24} />
                  </View>
                  <View style={styles.roleTextWrap}>
                    <Text style={styles.labourTdTitle} numberOfLines={1}>
                      {role.label}
                    </Text>
                    <Text style={styles.labourTdSub} numberOfLines={1}>
                      {getLaborShiftSummary(labor, role.key)}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.labourTdCount, { flex: 0.6 }]}>{count}</Text>
                <Money amount={amt} style={[styles.labourTdAmount, { flex: 1 }]} />
              </View>
            );
          })}

          <View style={styles.labourTableFooter}>
            <Text style={[styles.labourTotalLabel, { flex: 1.5 }]}>Total</Text>
            <Text style={[styles.labourTotalCount, { flex: 0.6 }]}>{todayWorkersCount}</Text>
            <Money amount={todayLaborCost} style={[styles.labourTotalAmount, { flex: 1 }]} />
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tabContent: {
    gap: Spacing.md,
  },
  emptySurface: {
    backgroundColor: Colors.light.surface,
    borderRadius: CardTokens.borderRadius,
    borderWidth: CardTokens.borderWidth,
    borderColor: Colors.light.border,
    ...Shadows.sm,
  },
  labourTableCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: CardTokens.borderRadius,
    borderWidth: CardTokens.borderWidth,
    borderColor: Colors.light.border,
    overflow: 'hidden',
    ...Shadows.sm,
  },
  labourTableHeader: {
    flexDirection: 'row',
    backgroundColor: Colors.light.brandBg,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  labourTh: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  labourTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 3,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  roleCell: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minWidth: 0,
  },
  roleIconWrap: {
    width: 32,
    height: 32,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  labourTdTitle: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
  },
  labourTdSub: {
    ...Typography.caption,
    fontSize: 11,
    color: Colors.light.textSecondary,
    marginTop: 1,
  },
  labourTdCount: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
  },
  labourTdAmount: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'right',
  },
  labourTableFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.smd,
    backgroundColor: Colors.light.surfaceMuted,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
  labourTotalLabel: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  labourTotalCount: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
  },
  labourTotalAmount: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.brand,
    textAlign: 'right',
  },
});
