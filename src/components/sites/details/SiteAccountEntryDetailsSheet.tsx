import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { IconSizes } from '@/constants/theme';
import { formatDateDisplay, formatDateHuman } from '@/lib/dateUtils';
import { formatCurrency } from '@/lib/finance';
import { resolveWorkGroupDisplayName } from '@/lib/laborShifts';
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
import {
  buildAttendanceBreakdown,
  parseSettlementBreakdown,
} from '@/components/sites/details/entryDetailsHelpers';
import {
  AttendanceBreakdownCard,
  SettlementBreakdownCard,
} from '@/components/sites/details/EntryDetailBreakdowns';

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
  onGoToSite?: (siteId: string) => void;
}

function CompactDetailRow({
  label,
  value,
  isLast = false,
}: {
  label: string;
  value: string;
  isLast?: boolean;
}) {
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
  onGoToSite,
}: SiteAccountEntryDetailsSheetProps) {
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
    { key: 'date', label: 'Date', value: formatDateDisplay(item.date) },
  ];
  if (presentation.quantityRateText) {
    detailRows.push({
      key: 'qty_rate',
      label: 'Quantity & Rate',
      value: presentation.quantityRateText,
    });
  }
  if (workGroupLabel) {
    detailRows.push({ key: 'work_group', label: 'Work Group', value: workGroupLabel });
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
    detailRows.push({ key: 'notes', label: 'Notes', value: cleanNotes });
  }

  const linkedSettlement = capabilities?.linkedSettlement ?? null;
  const isWeeklySalary = item.entryKind === 'labour_settlement';
  const settlementBreakdown = isWeeklySalary && linkedSettlement
    ? parseSettlementBreakdown(linkedSettlement.work_breakdown)
    : [];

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
    !readOnly && Boolean(isWeeklySalary && linkedSettlement && onReverseSettlement);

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
  ) : readOnly && onGoToSite && item.siteId ? (
    <View className="flex-row gap-smd">
      <Button
        title="Go to Site"
        variant="outline"
        onPress={() => {
          onClose();
          onGoToSite(item.siteId);
        }}
        icon={<AppIcon name="site" size={IconSizes.sm} tone="brand" />}
        className="flex-1"
        testID="report-entry-go-to-site"
      />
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
          <SettlementBreakdownCard settlementBreakdown={settlementBreakdown} />
        ) : null}

        {item.source === 'site_labor_daily' ? (
          <AttendanceBreakdownCard
            laborLoading={laborLoading}
            attendanceBreakdown={attendanceBreakdown}
          />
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
