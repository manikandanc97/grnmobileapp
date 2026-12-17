import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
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
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { formatCurrency } from '@/lib/finance';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  getLedgerEntryPresentation,
  type LedgerIconKind,
} from '@/lib/siteAccountsLedger';

interface SiteAccountLedgerRowProps {
  item: UnifiedLedgerItem;
  isSiteReadOnly?: boolean;
  isLastInGroup?: boolean;
  onEdit?: (item: UnifiedLedgerItem) => void;
  onDelete?: (item: UnifiedLedgerItem) => void;
}

function renderLedgerIcon(iconKind: LedgerIconKind) {
  switch (iconKind) {
    case 'cash_in':
      return {
        icon: <ArrowDownLeft size={16} color={Colors.light.success} strokeWidth={2.2} />,
        bg: Colors.light.successBg,
      };
    case 'cash_out':
      return {
        icon: <ArrowUpRight size={16} color={Colors.light.error} strokeWidth={2.2} />,
        bg: Colors.light.errorBg,
      };
    case 'material':
      return {
        icon: <Package size={16} color={Colors.light.brand} strokeWidth={2} />,
        bg: Colors.light.brandBg,
      };
    case 'labour_payment':
      return {
        icon: <HardHat size={16} color={Colors.light.accentInk} strokeWidth={2} />,
        bg: Colors.light.accentBg,
      };
    case 'supplier_payment':
      return {
        icon: <Store size={16} color={Colors.light.brand} strokeWidth={2} />,
        bg: Colors.light.brandBg,
      };
    case 'machinery':
      return {
        icon: <Truck size={16} color={Colors.light.textSecondary} strokeWidth={2} />,
        bg: Colors.light.surfaceMuted,
      };
    case 'subcontract':
      return {
        icon: <Hammer size={16} color={Colors.light.textSecondary} strokeWidth={2} />,
        bg: Colors.light.surfaceMuted,
      };
    case 'expense':
    default:
      return {
        icon: <Receipt size={16} color={Colors.light.textSecondary} strokeWidth={2} />,
        bg: Colors.light.surfaceMuted,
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
  const presentation = getLedgerEntryPresentation(item);
  const canMutate = presentation.isEditable && !isSiteReadOnly;
  const { icon, bg } = renderLedgerIcon(presentation.iconKind);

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

  const amountColor =
    presentation.amountTone === 'success'
      ? Colors.light.success
      : presentation.amountTone === 'error'
        ? Colors.light.error
        : Colors.light.text;

  const statusColor =
    presentation.statusTone === 'warning'
      ? Colors.light.warning
      : presentation.statusTone === 'info'
        ? Colors.light.brand
        : Colors.light.textMuted;

  const content = (
    <View style={[styles.row, !isLastInGroup && styles.rowDivider]}>
      <View style={[styles.iconBox, { backgroundColor: bg }]}>{icon}</View>

      <View style={styles.mainCol}>
        <Text style={styles.description} numberOfLines={2}>
          {item.description}
        </Text>
        <Text style={styles.metaText} numberOfLines={1}>
          {metaLine}
        </Text>
      </View>

      <View style={styles.amountCol}>
        <Text style={[styles.amountText, { color: amountColor }]} numberOfLines={1}>
          {`${presentation.amountPrefix}${formatCurrency(item.amount)}`}
        </Text>
        {presentation.statusLabel ? (
          <Text style={[styles.statusText, { color: statusColor }]} numberOfLines={1}>
            {presentation.statusLabel}
          </Text>
        ) : null}
      </View>

      {canMutate && onDelete ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Delete ${item.description}`}
          hitSlop={10}
          onPress={(e) => {
            e.stopPropagation();
            onDelete(item);
          }}
          style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
        >
          <Trash2 size={15} color={Colors.light.textMuted} strokeWidth={2} />
        </Pressable>
      ) : null}
    </View>
  );

  if (canMutate && onEdit) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit ${item.description}`}
        onPress={() => onEdit(item)}
        style={({ pressed }) => [styles.pressableWrap, pressed && styles.rowPressed]}
      >
        {content}
      </Pressable>
    );
  }

  return <View style={styles.pressableWrap}>{content}</View>;
});

const styles = StyleSheet.create({
  pressableWrap: {
    backgroundColor: Colors.light.surface,
  },
  rowPressed: {
    backgroundColor: Colors.light.surfaceMuted,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.smd,
    paddingVertical: 10,
    gap: Spacing.smd,
    minHeight: 54,
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  mainCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  description: {
    ...Typography.cardTitle,
    fontSize: 14,
    lineHeight: 19,
    color: Colors.light.text,
  },
  metaText: {
    ...Typography.caption,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textSecondary,
  },
  amountCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    flexShrink: 0,
    gap: 1,
  },
  amountText: {
    ...Typography.financialSmall,
    fontSize: 14,
    lineHeight: 19,
  },
  statusText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
  },
  deleteBtn: {
    width: 32,
    height: 32,
    borderRadius: Radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -2,
  },
  pressed: {
    opacity: 0.65,
  },
});
