import React from 'react';
import { View, Pressable } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { EntityActionMenu, type ActionMenuItem } from '@/components/actions/EntityActionMenu';
import { Text } from '@/components/primitives/text';
import { useTheme } from '@/hooks/use-theme';
import { formatCurrency } from '@/lib/finance';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  getLedgerEntryCapabilities,
  getLedgerEntryPresentation,
  getLedgerRowDisplay,
  type LedgerIconKind,
} from '@/lib/siteAccountsLedger';
import { cn } from '@/lib/utils';
import type { WeeklyLabourSettlementRow } from '@/types/database';

interface SiteAccountLedgerRowProps {
  item: UnifiedLedgerItem;
  isSiteReadOnly?: boolean;
  settlements?: readonly WeeklyLabourSettlementRow[];
  allocatedAdvanceIds?: ReadonlySet<string>;
  isLastInGroup?: boolean;
  onViewDetails?: (item: UnifiedLedgerItem) => void;
  onEdit?: (item: UnifiedLedgerItem) => void;
  onDelete?: (item: UnifiedLedgerItem) => void;
  onReverseSettlement?: (settlement: WeeklyLabourSettlementRow) => void;
}

function renderLedgerIcon(iconKind: LedgerIconKind) {
  switch (iconKind) {
    case 'receipt':
      return {
        icon: <AppIcon name="receipt" size={IconSizes.sm} tone="success" />,
        bgClass: 'bg-success-bg',
      };
    case 'cash_in':
      return {
        icon: <AppIcon name="cashIn" size={IconSizes.sm} tone="success" />,
        bgClass: 'bg-success-bg',
      };
    case 'cash_out':
      return {
        icon: <AppIcon name="cashOut" size={IconSizes.sm} tone="error" />,
        bgClass: 'bg-error-bg',
      };
    case 'material':
      return {
        icon: <AppIcon name="materials" size={IconSizes.sm} tone="brand" />,
        bgClass: 'bg-brand-bg',
      };
    case 'labour_payment':
      return {
        icon: <AppIcon name="advance" size={IconSizes.sm} tone="accentInk" />,
        bgClass: 'bg-accent-bg',
      };
    case 'supplier_payment':
      return {
        icon: <AppIcon name="supplier" size={IconSizes.sm} tone="brand" />,
        bgClass: 'bg-brand-bg',
      };
    case 'machinery':
      return {
        icon: <AppIcon name="machinery" size={IconSizes.sm} tone="secondary" />,
        bgClass: 'bg-surface-muted',
      };
    case 'subcontract':
      return {
        icon: <AppIcon name="carpentry" size={IconSizes.sm} tone="secondary" />,
        bgClass: 'bg-surface-muted',
      };
    case 'expense':
    default:
      return {
        icon: <AppIcon name="expense" size={IconSizes.sm} tone="secondary" />,
        bgClass: 'bg-surface-muted',
      };
  }
}

export const SiteAccountLedgerRow = React.memo(function SiteAccountLedgerRow({
  item,
  isSiteReadOnly = false,
  settlements,
  allocatedAdvanceIds,
  isLastInGroup = false,
  onViewDetails,
  onEdit,
  onDelete,
  onReverseSettlement,
}: SiteAccountLedgerRowProps) {
  const theme = useTheme();
  const presentation = getLedgerEntryPresentation(item);
  const capabilities = getLedgerEntryCapabilities(item, {
    isSiteReadOnly,
    settlements,
    allocatedAdvanceIds,
  });
  const { icon, bgClass } = renderLedgerIcon(presentation.iconKind);

  const rowDisplay = getLedgerRowDisplay(item, capabilities.linkedSettlement);
  const displayTitle = rowDisplay.title;
  const displaySubtitle = rowDisplay.subtitle;

  const amountColorClass =
    presentation.amountTone === 'success'
      ? 'text-success'
      : presentation.amountTone === 'error'
        ? 'text-error'
        : 'text-foreground';

  const statusColorClass =
    presentation.statusTone === 'warning'
      ? 'text-warning'
      : presentation.statusTone === 'info'
        ? 'text-brand'
        : 'text-muted';

  const isDailyLabour = item.source === 'site_labor_daily';
  const menuSubtitle = [
    displaySubtitle ?? presentation.typeLabel,
    `${presentation.amountPrefix}${formatCurrency(item.amount)}`,
  ]
    .filter(Boolean)
    .join(' · ');

  const handleRowPress = () => {
    if (capabilities.canViewDetails && onViewDetails) {
      onViewDetails(item);
      return;
    }
    if (isDailyLabour && capabilities.canEdit && onEdit) {
      onEdit(item);
    }
  };

  const canPressRow =
    (capabilities.canViewDetails && Boolean(onViewDetails)) ||
    (isDailyLabour && capabilities.canEdit && Boolean(onEdit));

  const linkedSettlement = capabilities.linkedSettlement;
  const settlementActions: ActionMenuItem[] = [];
  if (
    item.entryKind === 'labour_settlement' &&
    !capabilities.canEdit &&
    !capabilities.canDelete &&
    linkedSettlement &&
    onReverseSettlement
  ) {
    settlementActions.push({
      key: 'reverse-settlement',
      label: 'Delete Entry',
      icon: <AppIcon name="delete" size={IconSizes.sm} tone="error" />,
      destructive: true,
      onPress: () => onReverseSettlement(linkedSettlement),
    });
  }

  const mainRowContent = (
    <>
      <View className={cn('w-9 h-9 rounded-sm items-center justify-center shrink-0', bgClass)}>
        {icon}
      </View>

      <View className="flex-1 min-w-0 gap-0.5">
        <Text className="text-body font-semibold text-foreground" numberOfLines={2}>
          {displayTitle}
        </Text>
        {displaySubtitle ? (
          <Text
            className="text-caption font-normal text-muted"
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {displaySubtitle}
          </Text>
        ) : null}
      </View>

      <View className="items-end justify-center shrink-0 gap-0.5">
        <Text className={cn('text-financial-small tabular-nums', amountColorClass)} numberOfLines={1}>
          {`${presentation.amountPrefix}${formatCurrency(Math.abs(item.amount))}`}
        </Text>
        {presentation.statusLabel ? (
          <Text className={cn('text-label', statusColorClass)} numberOfLines={1}>
            {presentation.statusLabel}
          </Text>
        ) : null}
      </View>
    </>
  );

  return (
    <View
      className={cn(
        'flex-row items-center bg-surface',
        !isLastInGroup && 'border-b border-border-subtle',
      )}
    >
      {canPressRow ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`View details for ${displayTitle}`}
          onPress={handleRowPress}
          className="flex-1 min-w-0 flex-row items-center pl-smd py-sm gap-smd min-h-14 active:bg-surface-muted"
        >
          {mainRowContent}
        </Pressable>
      ) : (
        <View className="flex-1 min-w-0 flex-row items-center pl-smd py-sm gap-smd min-h-14">
          {mainRowContent}
        </View>
      )}

      <View className="pl-smd pr-xs py-sm justify-center shrink-0">
        <EntityActionMenu
          title={displayTitle}
          subtitle={menuSubtitle}
          compactTrigger
          triggerIconColor={theme.textMuted}
          accessibilityLabel={`Actions for ${displayTitle}`}
          onViewDetails={
            capabilities.canViewDetails && onViewDetails
              ? () => onViewDetails(item)
              : undefined
          }
          onEdit={
            capabilities.canEdit && onEdit
              ? () => onEdit(item)
              : undefined
          }
          onDelete={
            capabilities.canDelete && onDelete
              ? () => onDelete(item)
              : undefined
          }
          editLabel={capabilities.editLabel}
          deleteLabel={capabilities.deleteLabel}
          customActions={settlementActions}
          readOnlyReason={capabilities.readOnlyReason}
          testID={`ledger-entry-menu-${item.id}`}
        />
      </View>
    </View>
  );
});
