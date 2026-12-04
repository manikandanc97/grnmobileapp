import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { router } from 'expo-router';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  Users,
  ArrowRight,
} from 'lucide-react-native';
import { WORKER_ROLES } from '@/services/siteLabor';
import { getRecordRoleShifts, getLaborShiftSummary } from '@/lib/laborShifts';
import { getTodayLocalDateStr, formatDateHuman } from '@/lib/dateUtils';
import { SiteLaborDailyRow } from '@/types/database';
import { Money } from '@/components/ui/Money';
import { SiteLabourTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { Button } from '@/components/ui/Button';
import { UiStyles } from '@/constants/uiStyles';
import { Colors, Spacing, Typography, Radius, Shadows, IconSizes } from '@/constants/theme';

interface SiteLabourTabProps {
  siteId: string;
  selectedDate: string;
  labor: SiteLaborDailyRow | null | undefined;
  laborLoading: boolean;
  cachedRecentRates: any | null;
  todayWorkersCount: number;
  todayLaborCost: number;
  onChangeDate: (days: number) => void;
  onOpenDatePicker: () => void;
  onOpenLabourModal: () => void;
}

export function SiteLabourTab({
  siteId,
  selectedDate,
  labor,
  laborLoading,
  cachedRecentRates,
  todayWorkersCount,
  todayLaborCost,
  onChangeDate,
  onOpenDatePicker,
  onOpenLabourModal,
}: SiteLabourTabProps) {
  const todayStr = getTodayLocalDateStr();

  return (
    <View style={styles.tabContent}>
      <View style={styles.dateSelectorCard}>
        <Pressable onPress={() => onChangeDate(-1)} style={styles.dateNavBtn}>
          <ChevronLeft size={IconSizes.md} color={Colors.light.text} />
        </Pressable>
        <Pressable onPress={onOpenDatePicker} style={styles.dateDisplayWrap}>
          <CalendarIcon size={16} color={Colors.light.brand} style={{ marginRight: 6 }} />
          <Text style={styles.dateDisplayText}>
            {selectedDate === todayStr ? 'Today • ' : ''}
            {formatDateHuman(selectedDate)}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => onChangeDate(1)}
          style={[styles.dateNavBtn, selectedDate >= todayStr && styles.dateNavBtnDisabled]}
          disabled={selectedDate >= todayStr}
        >
          <ChevronRight
            size={IconSizes.md}
            color={selectedDate >= todayStr ? Colors.light.textMuted : Colors.light.text}
          />
        </Pressable>
      </View>

      {laborLoading && !labor ? (
        <SiteLabourTabSkeleton />
      ) : (
        <>
          <View style={styles.labourTableCard}>
            <View style={styles.labourTableHeader}>
              <Text style={[styles.labourTh, { flex: 1.4 }]}>Category</Text>
              <Text style={[styles.labourTh, { flex: 0.7, textAlign: 'center' }]}>Count</Text>
              <Text style={[styles.labourTh, { flex: 1, textAlign: 'right' }]}>Amount</Text>
            </View>

            {todayWorkersCount === 0 ? (
              <View style={styles.labourEmptyRow}>
                <Users size={26} color={Colors.light.textMuted} />
                <Text style={styles.labourEmptyText}>
                  No attendance recorded for {formatDateHuman(selectedDate)}
                </Text>
              </View>
            ) : (
              WORKER_ROLES.map((role) => {
                const count = Number((labor as any)?.[role.countKey] ?? 0);
                if (count === 0) return null;
                const rate =
                  (labor as any)?.[role.rateKey] ??
                  (cachedRecentRates as any)?.[role.rateKey] ??
                  role.defaultRate;
                const amt = getRecordRoleShifts(labor, role.key) * rate;
                return (
                  <View key={role.key} style={styles.labourTableRow}>
                    <View style={{ flex: 1.4 }}>
                      <Text style={styles.labourTdTitle}>{role.label}</Text>
                      <Text style={styles.labourTdSub}>
                        {getLaborShiftSummary(labor, role.key)}
                      </Text>
                    </View>
                    <Text style={[styles.labourTdCount, { flex: 0.7 }]}>{count}</Text>
                    <Money amount={amt} style={[styles.labourTdAmount, { flex: 1 }]} />
                  </View>
                );
              })
            )}

            <View style={styles.labourTableFooter}>
              <Text style={[styles.labourTotalLabel, { flex: 1.4 }]}>Total</Text>
              <Text style={[styles.labourTotalCount, { flex: 0.7 }]}>{todayWorkersCount}</Text>
              <Money amount={todayLaborCost} style={[styles.labourTotalAmount, { flex: 1 }]} />
            </View>
          </View>

          <Button
            title={todayWorkersCount > 0 ? 'Edit Attendance' : 'Add Attendance'}
            onPress={onOpenLabourModal}
            icon={<Plus size={16} color={Colors.light.onPrimary} />}
          />

          <Button
            title="Weekly Salary Report"
            variant="outline"
            onPress={() =>
              router.push({
                pathname: '/(app)/labor/weekly',
                params: { siteId },
              } as never)
            }
            icon={<ArrowRight size={15} color={Colors.light.brand} />}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tabContent: {
    gap: Spacing.md,
  },
  dateSelectorCard: {
    ...UiStyles.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.sm,
    ...Shadows.sm,
  },
  dateNavBtn: {
    padding: 8,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surfaceMuted,
  },
  dateNavBtnDisabled: {
    opacity: 0.35,
  },
  dateDisplayWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateDisplayText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  labourTableCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
    ...Shadows.sm,
  },
  labourTableHeader: {
    flexDirection: 'row',
    backgroundColor: Colors.light.brandBg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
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
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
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
  labourEmptyRow: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.md,
    gap: 8,
  },
  labourEmptyText: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  labourTableFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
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
