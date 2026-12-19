import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Minus, Plus, Pencil } from 'lucide-react-native';
import { Input } from '@/components/primitives/input';
import { LabourIllustration } from './LabourIllustration';
import { Colors, Radius, Shadows, TouchTargets, Typography } from '@/constants/theme';
import { formatCurrency } from '@/lib/finance';

interface LabourAttendanceCardProps {
  roleKey: string;
  label: string;
  count: number;
  shiftLabel: string;
  rate: number;
  disabled?: boolean;
  compact?: boolean;
  onChangeCount: (nextCount: number) => void;
  onPressRate: () => void;
}

function getCardTint(roleKey: string) {
  if (roleKey === 'mason') return Colors.light.brandBg;
  if (roleKey === 'men_helper') return Colors.light.successBg;
  if (roleKey === 'women_helper') return Colors.light.accentBg;
  return Colors.light.surface;
}

export function LabourAttendanceCard({
  roleKey,
  label,
  count,
  shiftLabel,
  rate,
  disabled = false,
  compact = false,
  onChangeCount,
  onPressRate,
}: LabourAttendanceCardProps) {
  const bgTint = getCardTint(roleKey);

  return (
    <View style={[styles.card, { backgroundColor: bgTint }]}>
      {/* 1. Category Name */}
      <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
        {label}
      </Text>

      {/* 2. Work-Specific SVG Illustration */}
      <View style={styles.illustrationWrap}>
        <LabourIllustration categoryKey={roleKey} size={compact ? 54 : 62} />
      </View>

      {/* 3. Minus / Editable Count / Plus */}
      <View style={styles.stepper}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label} count`}
          disabled={disabled || count <= 0}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={() => onChangeCount(Math.max(0, count - 1))}
          style={({ pressed }) => [
            styles.stepBtn,
            (disabled || count <= 0) && styles.stepBtnDisabled,
            pressed && styles.pressed,
          ]}
        >
          <Minus size={14} color={count <= 0 ? Colors.light.textMuted : Colors.light.brand} strokeWidth={2.5} />
        </Pressable>

        <Input
          unstyled
          style={styles.countInput}
          keyboardType="number-pad"
          editable={!disabled}
          value={String(count)}
          selectTextOnFocus
          onChangeText={(txt) => {
            const digits = txt.replace(/[^0-9]/g, '');
            onChangeCount(digits ? parseInt(digits, 10) : 0);
          }}
          accessibilityLabel={`${label} worker count`}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label} count`}
          disabled={disabled}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={() => onChangeCount(count + 1)}
          style={({ pressed }) => [
            styles.stepBtn,
            disabled && styles.stepBtnDisabled,
            pressed && styles.pressed,
          ]}
        >
          <Plus size={14} color={Colors.light.brand} strokeWidth={2.5} />
        </Pressable>
      </View>

      {/* 4. Selected Shift Info */}
      <Text style={styles.shiftText} numberOfLines={1}>
        {shiftLabel}
      </Text>

      {/* 5. Compact Wage Rate */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit ${label} wage rate, currently ${formatCurrency(rate)}`}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        onPress={onPressRate}
        disabled={disabled}
        style={({ pressed }) => [styles.ratePill, pressed && styles.pressed]}
      >
        <Text style={styles.rateText} numberOfLines={1}>
          {formatCurrency(rate)}
        </Text>
        <Pencil size={10} color={Colors.light.brand} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 6,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    ...Shadows.sm,
  },
  title: {
    ...Typography.caption,
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
  },
  illustrationWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 3,
    minHeight: 40,
    width: '100%',
  },
  stepBtn: {
    width: 32,
    height: 34,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.brandBg,
  },
  stepBtnDisabled: {
    backgroundColor: Colors.light.surfaceMuted,
    opacity: 0.6,
  },
  countInput: {
    flex: 1,
    minWidth: 22,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.text,
    paddingVertical: 0,
  },
  shiftText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  ratePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: TouchTargets.compactVisual,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  rateText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  pressed: {
    opacity: 0.72,
  },
});
