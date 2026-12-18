import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDateDisplay, formatDateHuman } from '@/lib/dateUtils';
import { formatCurrency } from '@/lib/finance';
import {
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  EXTRA_SHIFTS,
  getDraftRoleTotals,
  getRecordRoleRawRate,
  LABOR_TRADES,
  readCustomWorkEntries,
  readCustomWorkShiftDraft,
  readLaborShiftDraft,
  readLumpSumEntries,
  resolveWorkGroupDisplayName,
  WORKER_ROLES,
} from '@/lib/laborShifts';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  formatLedgerEntryTitle,
  getLedgerEntryPresentation,
  type LedgerEntryCapabilities,
} from '@/lib/siteAccountsLedger';
import { extractWorkGroupFromNotes } from '@/lib/sitePaymentForm';
import { cn } from '@/lib/utils';
import { formatSalaryPeriodLabel } from '@/lib/weeklySalaryCalculations';
import { getExpenseById, type ExpenseWithSite } from '@/services/expenses';
import { getSiteLaborByDate } from '@/services/siteLabor';
import type { SiteLaborDailyRow, WeeklyLabourSettlementRow } from '@/types/database';

export interface SiteAccountEntryDetailsSheetProps {
  visible: boolean;
  item: UnifiedLedgerItem | null;
  siteName?: string;
  capabilities?: LedgerEntryCapabilities | null;
  readOnly?: boolean;
  onClose: () => void;
  onEdit?: (item: UnifiedLedgerItem) => void;
  onDelete?: (item: UnifiedLedgerItem) => void;
  onReverseSettlement?: (settlement: WeeklyLabourSettlementRow) => void;
}

interface CompactRowProps {
  label: string;
  value: string;
  isLast?: boolean;
}

function CompactDetailRow({ label, value, isLast = false }: CompactRowProps) {
  return (
    <View
      className={cn(
        'flex-row items-start justify-between gap-md px-md py-smd',
        !isLast && 'border-b border-border-subtle',
      )}
    >
      <Text className="text-caption text-foreground-secondary shrink-0">{label}</Text>
      <Text className="text-body font-medium text-foreground text-right flex-1">
        {value}
      </Text>
    </View>
  );
}

interface AttendanceLineItem {
  key: string;
  label: string;
  detail: string;
  amount: number;
}

function buildAttendanceBreakdown(row: SiteLaborDailyRow): {
  lines: AttendanceLineItem[];
  totalWorkers: number;
  totalWages: number;
} {
  const lines: AttendanceLineItem[] = [];
  const draft = readLaborShiftDraft(row);

  for (const role of WORKER_ROLES) {
    const rate = getRecordRoleRawRate(row, role.key) ?? 0;
    const { workers, shifts } = getDraftRoleTotals(
      draft.counts[role.key] || '0',
      draft.extras[role.key],
    );
    if (workers <= 0 && shifts <= 0) continue;

    const baseCount = parseInt(draft.counts[role.key] || '0', 10) || 0;
    const extras = draft.extras[role.key] ?? {};
    const shiftParts: string[] = [];
    if (baseCount > 0) shiftParts.push(`${baseCount} × 1s`);
    for (const shiftKey of EXTRA_SHIFTS) {
      const c = parseInt(extras[shiftKey] || '0', 10) || 0;
      if (c > 0) shiftParts.push(`${c} × ${shiftKey}s`);
    }

    lines.push({
      key: `role:${role.key}`,
      label: role.label,
      detail: `${shiftParts.join(', ')} @ ${formatCurrency(rate)}`,
      amount: shifts * rate,
    });
  }

  const customEntries = readCustomWorkEntries(row);
  const customDraft = readCustomWorkShiftDraft(row);
  for (const cw of customEntries) {
    const { workers, shifts } = getDraftRoleTotals(
      customDraft.counts[cw.key] || '0',
      customDraft.extras[cw.key],
    );
    if (workers <= 0 && shifts <= 0) continue;
    lines.push({
      key: `custom:${cw.key}`,
      label: cw.name,
      detail: `${workers} worker${workers === 1 ? '' : 's'} · ${shifts} shift${shifts === 1 ? '' : 's'} @ ${formatCurrency(cw.rate)}`,
      amount: shifts * cw.rate,
    });
  }

  const lumpSumMap = readLumpSumEntries(row);
  for (const [tradeKey, ls] of Object.entries(lumpSumMap)) {
    if (!ls || ls.amount <= 0) continue;
    const tradeLabel =
      LABOR_TRADES.find((t) => t.key === tradeKey)?.label ?? tradeKey;
    lines.push({
      key: `lump:${tradeKey}`,
      label: `${tradeLabel} (Lump Sum)`,
      detail: `${ls.persons} worker${ls.persons === 1 ? '' : 's'} · ${ls.labourDays} day${ls.labourDays === 1 ? '' : 's'}`,
      amount: ls.amount,
    });
  }

  return {
    lines,
    totalWorkers: calculateRecordLaborCount(row),
    totalWages: calculateRecordLaborCost(row),
  };
}

export function SiteAccountEntryDetailsSheet({
  visible,
  item,
  siteName,
  capabilities,
  readOnly = false,
  onClose,
  onEdit,
  onDelete,
  onReverseSettlement,
}: SiteAccountEntryDetailsSheetProps) {
  const theme = useTheme();
  const [loadedExpense, setLoadedExpense] = useState<{
    itemId: string;
    data: ExpenseWithSite | null;
  } | null>(null);
  const [loadedLabor, setLoadedLabor] = useState<{
    itemId: string;
    data: SiteLaborDailyRow | null;
    loading: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    if (!visible || !item) return;

    const targetItemId = item.id;
    if (item.source === 'expenses' && item.sourceId) {
      getExpenseById(item.sourceId)
        .then((res) => {
          if (active) setLoadedExpense({ itemId: targetItemId, data: res });
        })
        .catch(() => {
          if (active) setLoadedExpense({ itemId: targetItemId, data: null });
        });
    } else if (item.source === 'site_labor_daily') {
      getSiteLaborByDate(item.siteId, item.date)
        .then((res) => {
          if (active) setLoadedLabor({ itemId: targetItemId, data: res, loading: false });
        })
        .catch(() => {
          if (active) setLoadedLabor({ itemId: targetItemId, data: null, loading: false });
        });
    }

    return () => {
      active = false;
    };
  }, [visible, item]);

  const expenseDetail =
    item && loadedExpense?.itemId === item.id ? loadedExpense.data : null;
  const laborRecord =
    item && loadedLabor?.itemId === item.id ? loadedLabor.data : null;
  const laborLoading =
    Boolean(item && item.source === 'site_labor_daily') &&
    (!loadedLabor || loadedLabor.itemId !== item?.id || loadedLabor.loading);

  const attendanceBreakdown = useMemo(
    () => (laborRecord ? buildAttendanceBreakdown(laborRecord) : null),
    [laborRecord],
  );

  if (!visible || !item) return null;

  const presentation = getLedgerEntryPresentation(item);
  const amountColorClass =
    presentation.amountTone === 'success'
      ? 'text-success'
      : presentation.amountTone === 'error'
        ? 'text-error'
        : 'text-foreground';

  const isLabourAdvance = item.entryKind === 'labour_advance';
  const { workGroup, cleanNotes } = isLabourAdvance
    ? extractWorkGroupFromNotes(expenseDetail?.notes)
    : { workGroup: 'general', cleanNotes: expenseDetail?.notes?.trim() ?? '' };

  const workGroupLabel =
    isLabourAdvance && workGroup !== 'general'
      ? resolveWorkGroupDisplayName(workGroup)
      : isLabourAdvance
        ? 'General (All Trades)'
        : null;

  const detailRows: { key: string; label: string; value: string }[] = [
    {
      key: 'date',
      label: 'Date',
      value: formatDateDisplay(item.date),
    },
  ];

  if (presentation.quantityRateText) {
    detailRows.push({
      key: 'qty_rate',
      label: 'Quantity & Rate',
      value: presentation.quantityRateText,
    });
  }

  if (workGroupLabel) {
    detailRows.push({
      key: 'work_group',
      label: 'Work Group',
      value: workGroupLabel,
    });
  }

  if (item.supplierName) {
    detailRows.push({
      key: 'supplier',
      label: isLabourAdvance
        ? 'Recipient'
        : item.entryKind === 'payment_in'
          ? 'Received From'
          : 'Party / Supplier',
      value: item.supplierName,
    });
  }

  if (cleanNotes) {
    detailRows.push({
      key: 'notes',
      label: 'Notes',
      value: cleanNotes,
    });
  }

  const linkedSettlement = capabilities?.linkedSettlement ?? null;
  const isWeeklySalary = item.entryKind === 'labour_settlement';
  const rawBreakdown: unknown[] =
    isWeeklySalary && linkedSettlement && Array.isArray(linkedSettlement.work_breakdown)
      ? (linkedSettlement.work_breakdown as unknown[])
      : [];
  const settlementBreakdown = rawBreakdown
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object' && !Array.isArray(entry)))
    .map((entry, idx) => {
      const key = typeof entry.key === 'string' && entry.key.trim() ? entry.key.trim() : `group_${idx}`;
      const rawLabel = typeof entry.label === 'string' ? entry.label.trim() : '';
      const label = rawLabel
        ? resolveWorkGroupDisplayName(rawLabel)
        : resolveWorkGroupDisplayName(key);
      const grossWages = Number(entry.grossWages ?? entry.amount ?? 0) || 0;
      const advancesDeducted = Number(entry.advancesDeducted ?? 0) || 0;
      const salaryPayment =
        entry.salaryPayment !== undefined || entry.netPaid !== undefined
          ? Number(entry.salaryPayment ?? entry.netPaid ?? 0) || 0
          : Math.max(0, grossWages - advancesDeducted);
      return { key, label, grossWages, advancesDeducted, salaryPayment };
    });

  const effectiveDetailRows =
    isWeeklySalary && linkedSettlement
      ? [
          {
            key: 'salary_week',
            label: 'Salary Week',
            value: formatSalaryPeriodLabel(
              linkedSettlement.week_start,
              linkedSettlement.week_end,
            ),
          },
          {
            key: 'payment_date',
            label: 'Payment Date',
            value: formatDateHuman(linkedSettlement.settlement_date),
          },
          ...(cleanNotes ? [{ key: 'notes', label: 'Notes', value: cleanNotes }] : []),
        ]
      : detailRows;

  const canEdit = !readOnly && Boolean(capabilities?.canEdit && onEdit);
  const canDelete = !readOnly && Boolean(capabilities?.canDelete && onDelete);
  const canDeleteSettlement =
    !readOnly &&
    Boolean(isWeeklySalary && linkedSettlement && onReverseSettlement);

  const footerNode = isWeeklySalary ? (
    <View className="flex-row gap-smd">
      {canDeleteSettlement && linkedSettlement ? (
        <Button
          title="Delete Entry"
          variant="outline"
          onPress={() => {
            onClose();
            onReverseSettlement?.(linkedSettlement);
          }}
          icon={<AppIcon name="delete" size={IconSizes.sm} tone="error" />}
          className="flex-1 border-error"
          textClassName="text-error"
        />
      ) : null}
      <Button
        title="Close"
        variant="secondary"
        onPress={onClose}
        icon={<AppIcon name="close" size={IconSizes.sm} tone="default" />}
        className="flex-1"
      />
    </View>
  ) : canEdit || canDelete ? (
    <View className="flex-row gap-smd">
      {canDelete ? (
        <Button
          title={capabilities?.deleteLabel ?? 'Delete'}
          variant="outline"
          onPress={() => {
            onClose();
            onDelete?.(item);
          }}
          icon={<AppIcon name="delete" size={IconSizes.sm} tone="error" />}
          className="flex-1 border-error"
          textClassName="text-error"
        />
      ) : null}
      {canEdit ? (
        <Button
          title={capabilities?.editLabel ?? 'Edit'}
          onPress={() => {
            onClose();
            onEdit?.(item);
          }}
          icon={<AppIcon name="edit" size={IconSizes.sm} tone="onPrimary" />}
          className="flex-1"
        />
      ) : null}
    </View>
  ) : undefined;

  const subtitleText = [siteName, presentation.typeLabel].filter(Boolean).join(' · ');

  return (
    <BottomSheetModal
      visible={visible}
      title={isWeeklySalary ? 'Weekly Salary Details' : formatLedgerEntryTitle(item)}
      subtitle={subtitleText}
      titleNumberOfLines={0}
      scrollResetKey={item.id}
      onClose={onClose}
      closeAccessibilityLabel="Close entry details"
      keyboardAware={false}
      scrollable
      footer={footerNode}
      testID="site-account-entry-details-sheet"
    >
      <View className="gap-smd pt-xs">
        <View className="rounded-card bg-surface-muted border border-border px-md py-smd">
          <View className="gap-0.5">
            <Text className="text-label text-muted uppercase tracking-wider">
              {isWeeklySalary ? 'Total Payment' : 'Amount'}
            </Text>
            <Text className={cn('text-financial-large tabular-nums', amountColorClass)}>
              {`${presentation.amountPrefix}${formatCurrency(Math.abs(item.amount))}`}
            </Text>
          </View>
        </View>

        <View className="rounded-card bg-surface border border-border overflow-hidden">
          {effectiveDetailRows.map((row, index) => (
            <CompactDetailRow
              key={row.key}
              label={row.label}
              value={row.value}
              isLast={index === effectiveDetailRows.length - 1}
            />
          ))}
        </View>

        {isWeeklySalary && settlementBreakdown.length > 0 ? (
          <View className="rounded-card bg-surface border border-border overflow-hidden">
            <View className="px-md py-sm bg-surface-muted border-b border-border-subtle">
              <Text className="text-caption font-bold text-foreground">
                Work-Group Breakdown
              </Text>
            </View>
            {settlementBreakdown.map((wg, index) => (
              <View
                key={wg.key}
                className={cn(
                  'px-md py-sm gap-xs',
                  index < settlementBreakdown.length - 1 && 'border-b border-border-subtle',
                )}
              >
                <Text className="text-body font-bold text-heading">{wg.label}</Text>
                <View className="flex-row items-center justify-between">
                  <Text className="text-caption text-foreground-secondary">Total Wages</Text>
                  <Text className="text-caption font-semibold tabular-nums text-foreground">
                    {formatCurrency(wg.grossWages)}
                  </Text>
                </View>
                {wg.advancesDeducted > 0 ? (
                  <View className="flex-row items-center justify-between">
                    <Text className="text-caption text-foreground-secondary">Advance Deducted</Text>
                    <Text className="text-caption font-semibold tabular-nums text-error">
                      -{formatCurrency(wg.advancesDeducted)}
                    </Text>
                  </View>
                ) : null}
                <View className="flex-row items-center justify-between pt-0.5">
                  <Text className="text-caption font-semibold text-primary">Salary Payment</Text>
                  <Text className="text-financial-small font-bold tabular-nums text-primary">
                    {formatCurrency(wg.salaryPayment)}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {item.source === 'site_labor_daily' ? (
          <View className="rounded-card bg-surface border border-border overflow-hidden">
            <View className="px-md py-sm bg-surface-muted border-b border-border-subtle flex-row items-center justify-between">
              <Text className="text-caption font-bold text-foreground">
                Attendance Breakdown
              </Text>
              {attendanceBreakdown ? (
                <Text className="text-label text-foreground-secondary">
                  {attendanceBreakdown.totalWorkers}{' '}
                  {attendanceBreakdown.totalWorkers === 1 ? 'worker' : 'workers'}
                </Text>
              ) : null}
            </View>

            {laborLoading ? (
              <View className="py-md items-center justify-center">
                <ActivityIndicator size="small" color={theme.brand} />
              </View>
            ) : attendanceBreakdown && attendanceBreakdown.lines.length > 0 ? (
              <>
                {attendanceBreakdown.lines.map((line, index) => (
                  <View
                    key={line.key}
                    className={cn(
                      'flex-row items-center justify-between gap-sm px-md py-sm',
                      index < attendanceBreakdown.lines.length - 1 &&
                        'border-b border-border-subtle',
                    )}
                  >
                    <View className="flex-1 min-w-0 gap-0.5">
                      <Text className="text-body font-medium text-foreground">
                        {line.label}
                      </Text>
                      <Text className="text-caption text-foreground-secondary">
                        {line.detail}
                      </Text>
                    </View>
                    <Text className="text-financial-small tabular-nums text-foreground shrink-0">
                      {formatCurrency(line.amount)}
                    </Text>
                  </View>
                ))}
                <View className="flex-row items-center justify-between px-md py-sm bg-surface-muted border-t border-border-subtle">
                  <Text className="text-caption font-semibold text-foreground-secondary">
                    Total Daily Wages
                  </Text>
                  <Text className="text-financial-small tabular-nums font-bold text-foreground">
                    {formatCurrency(attendanceBreakdown.totalWages)}
                  </Text>
                </View>
              </>
            ) : (
              <View className="px-md py-sm">
                <Text className="text-caption text-foreground-secondary">
                  Detailed attendance breakdown is unavailable for this record.
                </Text>
              </View>
            )}
          </View>
        ) : null}

        {!readOnly && !isWeeklySalary && capabilities?.readOnlyReason ? (
          <View className="flex-row items-start gap-sm rounded-md bg-surface-muted border border-border px-md py-smd">
            <View className="mt-0.5 shrink-0">
              <AppIcon name="lock" size={IconSizes.sm} tone="warning" />
            </View>
            <Text className="text-caption text-foreground-secondary flex-1">
              {capabilities.readOnlyReason}
            </Text>
          </View>
        ) : null}
      </View>
    </BottomSheetModal>
  );
}
