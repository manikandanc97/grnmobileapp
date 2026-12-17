import React from 'react';
import { View, Pressable } from 'react-native';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Hammer,
  HardHat,
  Package,
  Receipt,
  Store,
  Trash2,
  Truck,
} from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { useTheme } from '@/hooks/use-theme';
import { formatCurrency } from '@/lib/finance';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  getLedgerEntryPresentation,
  type LedgerIconKind,
} from '@/lib/siteAccountsLedger';
import { cn } from '@/lib/utils';

interface SiteAccountLedgerRowProps {
  item: UnifiedLedgerItem;
  isSiteReadOnly?: boolean;
  isLastInGroup?: boolean;
  onEdit?: (item: UnifiedLedgerItem) => void;
  onDelete?: (item: UnifiedLedgerItem) => void;
}

function renderLedgerIcon(iconKind: LedgerIconKind, theme: ReturnType<typeof useTheme>) {
  switch (iconKind) {
    case 'cash_in':
      return {
        icon: <ArrowDownLeft size={16} color={theme.success} strokeWidth={2.2} />,
        bgClass: 'bg-success-bg',
      };
    case 'cash_out':
      return {
        icon: <ArrowUpRight size={16} color={theme.error} strokeWidth={2.2} />,
        bgClass: 'bg-error-bg',
      };
    case 'material':
      return {
        icon: <Package size={16} color={theme.brand} strokeWidth={2} />,
        bgClass: 'bg-brand-bg',
      };
    case 'labour_payment':
      return {
        icon: <HardHat size={16} color={theme.accentInk} strokeWidth={2} />,
        bgClass: 'bg-accent-bg',
      };
    case 'supplier_payment':
      return {
        icon: <Store size={16} color={theme.brand} strokeWidth={2} />,
        bgClass: 'bg-brand-bg',
      };
    case 'machinery':
      return {
        icon: <Truck size={16} color={theme.textSecondary} strokeWidth={2} />,
        bgClass: 'bg-surface-muted',
      };
    case 'subcontract':
      return {
        icon: <Hammer size={16} color={theme.textSecondary} strokeWidth={2} />,
        bgClass: 'bg-surface-muted',
      };
    case 'expense':
    default:
      return {
        icon: <Receipt size={16} color={theme.textSecondary} strokeWidth={2} />,
        bgClass: 'bg-surface-muted',
      };
  }
}

export const SiteAccountLedgerRow = React.memo(function SiteAccountLedgerRow({
  item,
  isSiteReadOnly = false,
  isLastInGroup = false,
  onEdit,
  onDelete,
}: SiteAccountLedgerRowProps) {
  const theme = useTheme();
  const presentation = getLedgerEntryPresentation(item);
  const canDelete = presentation.isEditable && !isSiteReadOnly;
  const canEdit = (presentation.isEditable || item.source === 'site_labor_daily') && !isSiteReadOnly;
  const { icon, bgClass } = renderLedgerIcon(presentation.iconKind, theme);

  const metaParts: string[] = [];
  if (presentation.quantityRateText) {
    metaParts.push(presentation.quantityRateText);
  }
  if (item.supplierName) {
    metaParts.push(item.supplierName);
  }
  if (metaParts.length === 0 || presentation.typeLabel !== 'Expense') {
    metaParts.push(presentation.typeLabel);
  }
  const metaLine = metaParts.join(' · ');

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

  const showMetaLine = item.entryKind !== 'labour_wages' && metaLine.length > 0;

  const content = (
    <View
      className={cn(
        'flex-row items-center px-smd py-sm gap-smd min-h-14',
        !isLastInGroup && 'border-b border-border-subtle',
      )}
    >
      <View className={cn('w-9 h-9 rounded-sm items-center justify-center shrink-0', bgClass)}>
        {icon}
      </View>

      <View className="flex-1 min-w-0 gap-0.5">
        <Text className="text-body font-semibold text-foreground" numberOfLines={2}>
          {item.description}
        </Text>
        {showMetaLine ? (
          <Text className="text-caption text-foreground-secondary" numberOfLines={1}>
            {metaLine}
          </Text>
        ) : null}
      </View>

      <View className="items-end justify-center shrink-0 gap-0.5">
        <Text className={cn('text-financial-small tabular-nums', amountColorClass)} numberOfLines={1}>
          {`${presentation.amountPrefix}${formatCurrency(item.amount)}`}
        </Text>
        {presentation.statusLabel ? (
          <Text className={cn('text-label', statusColorClass)} numberOfLines={1}>
            {presentation.statusLabel}
          </Text>
        ) : null}
      </View>

      {canDelete && onDelete ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Delete ${item.description}`}
          hitSlop={10}
          onPress={(e) => {
            e.stopPropagation();
            onDelete(item);
          }}
          className="w-8 h-8 rounded-xs items-center justify-center active:opacity-pressed"
        >
          <Trash2 size={15} color={theme.textMuted} strokeWidth={2} />
        </Pressable>
      ) : null}
    </View>
  );

  if (canEdit && onEdit) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit ${item.description}`}
        onPress={() => onEdit(item)}
        className="bg-surface active:bg-surface-muted"
      >
        {content}
      </Pressable>
    );
  }

  return <View className="bg-surface">{content}</View>;
});
