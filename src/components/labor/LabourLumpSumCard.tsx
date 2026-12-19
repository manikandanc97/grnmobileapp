import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Input } from '@/components/primitives/input';
import { LumpSumEntry } from '@/lib/laborShifts';
import { parseWholeInt } from '@/hooks/useLabourAttendanceForm';
import { Colors, Spacing, TouchTargets, Typography, Radius, Shadows } from '@/constants/theme';

function sanitizeDecimalInput(txt: string): string {
  const cleaned = txt.replace(/[^0-9.]/g, '');
  const dotIdx = cleaned.indexOf('.');
  if (dotIdx === -1) return cleaned;
  return cleaned.slice(0, dotIdx + 1) + cleaned.slice(dotIdx + 1).replace(/\./g, '');
}

interface LabourModeToggleProps {
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
}

export function LabourModeToggle({ enabled, onToggle }: LabourModeToggleProps) {
  return (
    <View style={styles.modeToggleCard}>
      <Text style={styles.modeToggleLabel}>Entry Mode</Text>
      <View style={styles.modeTogglePills}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Wage Rate entry mode"
          accessibilityState={{ selected: !enabled }}
          onPress={() => onToggle(false)}
          style={[styles.modePill, !enabled && styles.modePillActive]}
        >
          <Text style={[styles.modePillText, !enabled && styles.modePillTextActive]}>
            Wage Rate
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fixed Amount entry mode"
          accessibilityState={{ selected: enabled }}
          onPress={() => onToggle(true)}
          style={[styles.modePill, enabled && styles.modePillActive]}
        >
          <Text style={[styles.modePillText, enabled && styles.modePillTextActive]}>
            Fixed Amount
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

interface LabourLumpSumCardProps {
  tradeLabel: string;
  entry: LumpSumEntry;
  onUpdate: (patch: Partial<LumpSumEntry>) => void;
}

export function LabourLumpSumCard({ tradeLabel, entry, onUpdate }: LabourLumpSumCardProps) {
  const [draftDays, setDraftDays] = useState<string | null>(null);
  const [draftAmount, setDraftAmount] = useState<string | null>(null);

  const labourDaysText = draftDays !== null ? draftDays : (entry.labourDays ? String(entry.labourDays) : '');
  const amountText = draftAmount !== null ? draftAmount : (entry.amount ? String(entry.amount) : '');

  return (
    <View style={styles.lumpSumCard}>
      <Text style={styles.lumpSumTitle}>{tradeLabel} — Fixed Amount Entry</Text>
      <Text style={styles.lumpSumHint}>
        Manual fixed amount is used for {tradeLabel}. Wage-rate counts are excluded to prevent
        double counting.
      </Text>

      <View style={styles.lumpFieldRow}>
        <View style={styles.lumpField}>
          <Text style={styles.lumpLabel}>Persons</Text>
          <Input
            unstyled
            style={styles.lumpInput}
            keyboardType="number-pad"
            value={String(entry.persons || '')}
            placeholder="0"
            onChangeText={(txt) => onUpdate({ persons: parseWholeInt(txt) })}
          />
        </View>
        <View style={styles.lumpField}>
          <Text style={styles.lumpLabel}>Shift Details</Text>
          <Input
            unstyled
            style={styles.lumpInput}
            value={entry.shift}
            placeholder="e.g. 1"
            onChangeText={(txt) => onUpdate({ shift: txt })}
          />
        </View>
      </View>

      <View style={styles.lumpFieldRow}>
        <View style={styles.lumpField}>
          <Text style={styles.lumpLabel}>Labour Days</Text>
          <Input
            unstyled
            style={styles.lumpInput}
            keyboardType="decimal-pad"
            value={labourDaysText}
            placeholder="0"
            onChangeText={(txt) => {
              const sanitized = sanitizeDecimalInput(txt);
              setDraftDays(sanitized);
              if (!sanitized) {
                onUpdate({ labourDays: 0 });
                return;
              }
              if (!sanitized.endsWith('.')) {
                const n = Number(sanitized);
                if (Number.isFinite(n) && n >= 0) {
                  onUpdate({ labourDays: n });
                }
              }
            }}
            onBlur={() => setDraftDays(null)}
          />
        </View>
        <View style={styles.lumpField}>
          <Text style={styles.lumpLabel}>Amount (₹)</Text>
          <Input
            unstyled
            style={styles.lumpInput}
            keyboardType="decimal-pad"
            value={amountText}
            placeholder="0"
            onChangeText={(txt) => {
              const sanitized = sanitizeDecimalInput(txt);
              setDraftAmount(sanitized);
              if (!sanitized) {
                onUpdate({ amount: 0 });
                return;
              }
              if (!sanitized.endsWith('.')) {
                const n = Number(sanitized);
                if (Number.isFinite(n) && n >= 0) {
                  onUpdate({ amount: n });
                }
              }
            }}
            onBlur={() => setDraftAmount(null)}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  modeToggleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  modeToggleLabel: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
  },
  modeTogglePills: {
    flexDirection: 'row',
    gap: 6,
  },
  modePill: {
    minHeight: TouchTargets.min,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  modePillActive: {
    backgroundColor: Colors.light.brand,
    borderColor: Colors.light.brand,
  },
  modePillText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  modePillTextActive: {
    color: Colors.light.onPrimary,
  },
  lumpSumCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    gap: 12,
    ...Shadows.sm,
  },
  lumpSumTitle: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  lumpSumHint: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    backgroundColor: Colors.light.accentBg,
    padding: 8,
    borderRadius: Radius.sm,
  },
  lumpFieldRow: {
    flexDirection: 'row',
    gap: 10,
  },
  lumpField: {
    flex: 1,
    gap: 4,
  },
  lumpLabel: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  lumpInput: {
    height: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceMuted,
    paddingHorizontal: 12,
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
});
