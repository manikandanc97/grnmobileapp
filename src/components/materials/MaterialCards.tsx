import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowDownUp } from 'lucide-react-native';
import { MaterialItem } from '@/types/dashboard';
import { MaterialMovementRow } from '@/types/database';
import { MaterialStockSummary } from '@/services/materials';
import { EntityActionMenu } from '@/components/actions/EntityActionMenu';
import { Money } from '@/components/ui/Money';
import { formatCurrency } from '@/lib/finance';
import {
  CardTokens,
  Colors,
  Radius,
  Shadows,
  Spacing,
  TouchTargets,
  Typography,
} from '@/constants/theme';

export function MaterialStockCard({
  item,
  isSiteReadOnly,
  onPressLogUsage,
}: {
  item: MaterialStockSummary;
  isSiteReadOnly: boolean;
  onPressLogUsage: (item: MaterialStockSummary) => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardRow}>
        <View style={styles.cardInfo}>
          <Text style={styles.cardTitle} numberOfLines={2}>
            {item.name}
          </Text>
          <Text style={styles.cardSub} numberOfLines={1}>
            {item.category}
          </Text>
        </View>
        <View style={styles.stockBadge}>
          <Text style={styles.stockQty}>
            {item.availableQuantity} {item.unit}
          </Text>
          <Text style={styles.stockLabel}>Available</Text>
        </View>
      </View>
      <View style={styles.stockMetaRow}>
        <Text style={styles.metaText}>
          Purchased: {item.totalPurchased} {item.unit}
        </Text>
        <Text style={styles.metaText}>
          Used: {item.totalUsed} {item.unit}
        </Text>
        {!isSiteReadOnly && (
          <Pressable
            testID={`log-usage-btn-${item.name}`}
            accessibilityRole="button"
            accessibilityLabel={`Log Usage for ${item.name}`}
            onPress={() => onPressLogUsage(item)}
            style={({ pressed }) => [styles.adjustBtn, pressed && styles.pressed]}
          >
            <ArrowDownUp size={13} color={Colors.light.brand} strokeWidth={2} />
            <Text style={styles.adjustBtnText}>Log Usage</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function MaterialPurchaseCard({
  item,
  isSiteReadOnly,
  onEdit,
  onDelete,
}: {
  item: MaterialItem;
  isSiteReadOnly: boolean;
  onEdit: (mat: MaterialItem) => void;
  onDelete: (mat: MaterialItem) => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={() => {
        if (!isSiteReadOnly) onEdit(item);
      }}
    >
      <View style={styles.cardRow}>
        <View style={styles.cardInfo}>
          <Text style={styles.cardTitle} numberOfLines={2}>
            {item.name}
          </Text>
          <Text style={styles.cardSub}>
            {item.purchaseDate || item.lastUpdated} • {item.quantity} {item.unit} @ {formatCurrency(item.unitPrice)}
          </Text>
          {item.supplier ? (
            <Text style={styles.supplierText} numberOfLines={1} ellipsizeMode="tail">
              Supplier: {item.supplier}
            </Text>
          ) : null}
        </View>
        <View style={styles.rightCol}>
          <Money amount={item.totalCost} style={styles.totalCost} />
          {!isSiteReadOnly && (
            <EntityActionMenu
              title={item.name}
              subtitle={`${item.quantity} ${item.unit}`}
              editLabel="Edit Purchase"
              deleteLabel="Delete Purchase"
              onEdit={() => onEdit(item)}
              onDelete={() => onDelete(item)}
            />
          )}
        </View>
      </View>
    </Pressable>
  );
}

export function MaterialMovementCard({ item }: { item: MaterialMovementRow }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardRow}>
        <View style={styles.cardInfo}>
          <Text style={styles.cardTitle} numberOfLines={2}>
            {item.material_name}
          </Text>
          <Text style={styles.cardSub}>
            {item.movement_date} • {item.movement_type}
          </Text>
          {item.remarks ? <Text style={styles.metaText}>{item.remarks}</Text> : null}
        </View>
        <View style={styles.stockBadge}>
          <Text style={styles.stockQty}>
            {item.quantity > 0 && item.movement_type === 'ADJUSTMENT'
              ? `+${item.quantity}`
              : item.quantity}{' '}
            {item.unit}
          </Text>
          <Text style={styles.stockLabel}>{item.movement_type}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: CardTokens.borderRadius,
    padding: CardTokens.padding,
    borderWidth: CardTokens.borderWidth,
    borderColor: Colors.light.border,
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  cardPressed: {
    backgroundColor: Colors.light.surfaceMuted,
  },
  pressed: {
    opacity: 0.78,
  },
  cardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.smd,
  },
  cardInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  cardTitle: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  cardSub: {
    ...Typography.caption,
    fontWeight: '400',
    color: Colors.light.textMuted,
  },
  supplierText: {
    ...Typography.caption,
    fontWeight: '400',
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  stockBadge: {
    alignItems: 'flex-end',
    backgroundColor: Colors.light.selectedBg,
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.xs + 2,
    borderRadius: Radius.md,
  },
  stockQty: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  stockLabel: {
    ...Typography.caption,
    fontSize: 10,
    color: Colors.light.textSecondary,
    textTransform: 'uppercase',
  },
  stockMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
    paddingTop: Spacing.sm,
  },
  metaText: {
    ...Typography.caption,
    fontWeight: '400',
    color: Colors.light.textMuted,
  },
  adjustBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: TouchTargets.min,
    paddingHorizontal: Spacing.smd,
    paddingVertical: Spacing.xs + 2,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.selectedBg,
  },
  adjustBtnText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: Spacing.xs,
  },
  totalCost: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.brand,
  },
});
