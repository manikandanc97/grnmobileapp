import React from 'react';
import { View, Text, Modal, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput } from 'react-native';
import { Users, X, Check } from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { LabourAttendanceGrid } from '@/components/labor/LabourAttendanceGrid';
import { LabourShiftSelector, ShiftOptionValue, SHIFT_OPTIONS } from '@/components/labor/LabourShiftSelector';
import { LabourAttendanceSummary, SummaryBreakdownLine } from '@/components/labor/LabourAttendanceSummary';
import { LABOR_TRADES, TradeKey, LaborShiftDraft, getDraftRoleTotals } from '@/lib/laborShifts';
import { WORKER_ROLES } from '@/services/siteLabor';
import { formatDateHuman } from '@/lib/dateUtils';
import { Colors } from '@/constants/theme';
import { siteModalStyles as styles } from './siteModalStyles';

interface SiteLabourModalProps {
  visible: boolean;
  selectedDate: string;
  siteName: string;
  modalTrade: TradeKey;
  modalShift: ShiftOptionValue;
  workerCounts: Record<string, string>;
  workerShiftCounts: LaborShiftDraft;
  workerRates: Record<string, string>;
  rateEditorRoleKey: string | null;
  modalTotalWorkers: number;
  modalTotalWages: number;
  isSaving: boolean;
  isSaveDisabled?: boolean;
  onSelectTrade: (trade: TradeKey) => void;
  onSelectShift: (shift: ShiftOptionValue) => void;
  onChangeWorkerCount: (roleKey: string, nextCount: number) => void;
  onToggleRateEditor: (roleKey: string | null) => void;
  onChangeWorkerRate: (roleKey: string, val: string) => void;
  onClose: () => void;
  onSave: () => void;
}

export function SiteLabourModal({
  visible,
  selectedDate,
  siteName,
  modalTrade,
  modalShift,
  workerCounts,
  workerShiftCounts,
  workerRates,
  rateEditorRoleKey,
  modalTotalWorkers,
  modalTotalWages,
  isSaving,
  isSaveDisabled = false,
  onSelectTrade,
  onSelectShift,
  onChangeWorkerCount,
  onToggleRateEditor,
  onChangeWorkerRate,
  onClose,
  onSave,
}: SiteLabourModalProps) {
  const tradeConfig = LABOR_TRADES.find((t) => t.key === modalTrade) || LABOR_TRADES[0];
  const tradeRoles = WORKER_ROLES.filter((r) => tradeConfig.roleKeys.includes(r.key));
  const gridItems = tradeRoles.map((role) => {
    const countForShift =
      modalShift === '1'
        ? parseInt(workerCounts[role.key] || '0', 10) || 0
        : parseInt(workerShiftCounts[role.key]?.[modalShift] || '0', 10) || 0;
    const rateNum = Number(workerRates[role.key] ?? role.defaultRate) || 0;
    return {
      key: role.key,
      label: role.label,
      count: countForShift,
      rate: rateNum,
    };
  });
  const shiftLabel = SHIFT_OPTIONS.find((s) => s.value === modalShift)?.label || '1 Shift';

  const breakdown: SummaryBreakdownLine[] = [];
  WORKER_ROLES.forEach((role) => {
    const rateNum = Number(workerRates[role.key] ?? role.defaultRate) || 0;
    const totals = getDraftRoleTotals(workerCounts[role.key] || '0', workerShiftCounts[role.key]);
    if (totals.workers > 0) {
      const parts: string[] = [];
      const c1 = parseInt(workerCounts[role.key] || '0', 10) || 0;
      if (c1 > 0) parts.push(`${c1} × 1 shift`);
      (['0.5', '1.5', '2'] as const).forEach((s) => {
        const cs = parseInt(workerShiftCounts[role.key]?.[s] || '0', 10) || 0;
        if (cs > 0) parts.push(`${cs} × ${s} shifts`);
      });
      breakdown.push({
        key: role.key,
        label: role.label,
        detail: `${parts.join(' · ')} @ ₹${rateNum}`,
        amount: Math.round((totals.shifts * rateNum + Number.EPSILON) * 100) / 100,
      });
    }
  });

  const editingRole = rateEditorRoleKey ? WORKER_ROLES.find((r) => r.key === rateEditorRoleKey) : null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.modalOverlay}
      >
        <View style={styles.modalCardWide}>
          <View style={styles.modalHeader}>
            <View style={styles.modalHeaderTitleWrap}>
              <View style={[styles.modalHeaderIconBox, { backgroundColor: Colors.light.warningBg }]}>
                <Users size={18} color={Colors.light.warning} />
              </View>
              <View>
                <Text style={styles.modalTitle}>Labour Attendance</Text>
                <Text style={styles.modalSubtitle}>
                  {formatDateHuman(selectedDate)} • {siteName}
                </Text>
              </View>
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={styles.modalCloseBtn}>
              <X size={18} color={Colors.light.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            style={styles.modalScrollBody}
            contentContainerStyle={{ gap: 10, paddingBottom: 8 }}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.modalTradeTabs}
            >
              {LABOR_TRADES.map((trade) => {
                const active = trade.key === modalTrade;
                return (
                  <Pressable
                    key={trade.key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => onSelectTrade(trade.key)}
                    style={[styles.modalTradeTab, active && styles.modalTradeTabActive]}
                  >
                    <Text style={[styles.modalTradeTabText, active && styles.modalTradeTabTextActive]}>
                      {trade.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <LabourAttendanceGrid
              items={gridItems}
              shiftLabel={shiftLabel}
              disabled={isSaving}
              onChangeCount={onChangeWorkerCount}
              onPressRate={(roleKey) => onToggleRateEditor(rateEditorRoleKey === roleKey ? null : roleKey)}
            />

            {editingRole && (
              <View style={styles.compactRateEditor}>
                <Text style={styles.compactRateLabel}>{editingRole.label} Wage (₹/shift):</Text>
                <TextInput
                  style={styles.compactRateInput}
                  keyboardType="decimal-pad"
                  value={workerRates[editingRole.key] ?? String(editingRole.defaultRate)}
                  onChangeText={(txt) => onChangeWorkerRate(editingRole.key, txt.replace(/[^0-9.]/g, ''))}
                  selectTextOnFocus
                  autoFocus
                />
                <Pressable onPress={() => onToggleRateEditor(null)} style={styles.compactRateDone}>
                  <Check size={14} color={Colors.light.onPrimary} />
                </Pressable>
              </View>
            )}

            <LabourShiftSelector
              selectedShift={modalShift}
              onSelectShift={onSelectShift}
              disabled={isSaving}
            />

            <LabourAttendanceSummary
              totalWorkers={modalTotalWorkers}
              totalWages={modalTotalWages}
              breakdown={breakdown}
            />
          </ScrollView>

          <View style={styles.modalBtnRow}>
            <Button
              title="Cancel"
              variant="secondary"
              onPress={onClose}
              style={{ flex: 1, marginRight: 8 }}
              disabled={isSaving}
            />
            <Button
              title={isSaving ? 'Saving...' : 'Save Attendance'}
              onPress={onSave}
              style={{ flex: 1 }}
              disabled={isSaving || isSaveDisabled}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
