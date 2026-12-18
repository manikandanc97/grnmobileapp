import { EntityActionMenu } from '@/components/actions/EntityActionMenu';
import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcons } from '@/constants/icons';
import { ExpenseItem } from '@/types/dashboard';
import { Money } from '@/components/ui/Money';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Colors, IconSizes, IconStrokeWidths, Radius, Shadows, Spacing, Typography } from '@/constants/theme';

export interface ExpenseCardProps {
  expense: ExpenseItem;
  onPress: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}

export const ExpenseCard = React.memo(function ExpenseCard({ expense, onPress, onEdit, onDelete }: ExpenseCardProps) {
  const formattedDate = React.useMemo(() => {
    if (!expense.expenseDate) return '';
    const [y, m, d] = expense.expenseDate.split('-');
    return new Date(Number(y), Number(m) - 1, Number(d)).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
  }, [expense.expenseDate]);

  return (
    <Pressable
      style={({ pressed }) => [styles.container, pressed && styles.pressed]}
      onPress={onPress}
    >
      <View style={styles.header}>
        <View style={styles.categoryBadge}>
          <AppIcons.folder size={IconSizes.xs} color={Colors.light.textSecondary} strokeWidth={IconStrokeWidths.regular} />
          <Text style={styles.categoryText}>{expense.category}</Text>
        </View>
        <StatusBadge status={expense.paymentStatus} />
      </View>

      <Text style={styles.title} numberOfLines={2}>{expense.title}</Text>

      <View style={styles.subtextRow}>
        <View style={styles.detailItem}>
          <AppIcons.location size={IconSizes.xs} color={Colors.light.textMuted} strokeWidth={IconStrokeWidths.regular} />
          <Text style={styles.detailText} numberOfLines={1} ellipsizeMode="tail">{expense.siteName}</Text>
        </View>
        <Text style={styles.bulletSeparator}>•</Text>
        <View style={styles.dateDetailItem}>
          <AppIcons.calendar size={IconSizes.xs} color={Colors.light.textMuted} strokeWidth={IconStrokeWidths.regular} />
          <Text style={styles.dateText}>{formattedDate}</Text>
        </View>
      </View>

      <View style={styles.footer}>
        <View style={styles.footerLeft}>
          <Money amount={expense.amount} style={styles.amount} />
        </View>

        {(onEdit || onDelete) && (
          <EntityActionMenu
            title={expense.title}
            subtitle={[expense.category, expense.siteName].filter(Boolean).join(' • ')}
            accessibilityLabel={`Actions for ${expense.title}`}
            editLabel="Edit Expense"
            deleteLabel="Delete Expense"
            onEdit={onEdit}
            onDelete={onDelete}
          />
        )}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    marginBottom: 12,
    ...Shadows.sm,
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  categoryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surfaceMuted,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.xs,
    gap: 4,
  },
  categoryText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.light.textSecondary,
    textTransform: 'none',
    letterSpacing: 0.4,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
    marginBottom: 6,
    letterSpacing: -0.3,
  },
  subtextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 12,
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexShrink: 1,
    minWidth: 0,
  },
  dateDetailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexShrink: 0,
  },
  detailText: {
    ...Typography.caption,
    fontWeight: '400',
    color: Colors.light.textMuted,
    flexShrink: 1,
  },
  dateText: {
    ...Typography.caption,
    fontWeight: '400',
    color: Colors.light.textMuted,
  },
  bulletSeparator: {
    fontSize: 10,
    color: Colors.light.textMuted,
    flexShrink: 0,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingTop: 10,
  },
  footerLeft: {
    flex: 1,
    gap: 2,
  },
  amount: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.light.text,
  },
});
