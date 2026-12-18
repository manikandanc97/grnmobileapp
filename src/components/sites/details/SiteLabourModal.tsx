import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Check, Plus } from 'lucide-react-native';
import { Input } from '@/components/primitives/input';
import { Text } from '@/components/primitives/text';
import { AppTabs } from '@/components/ui/AppTabs';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { LabourAttendanceGrid } from '@/components/labor/LabourAttendanceGrid';
import { LabourShiftSelector, ShiftOptionValue, SHIFT_OPTIONS } from '@/components/labor/LabourShiftSelector';
import { LabourAttendanceSummary, SummaryBreakdownLine } from '@/components/labor/LabourAttendanceSummary';
import { useTheme } from '@/hooks/use-theme';
import { LABOR_TRADES, TradeKey, LaborShiftDraft, CustomWorkPreset, getDraftRoleTotals } from '@/lib/laborShifts';
import { WORKER_ROLES } from '@/services/siteLabor';
import { formatDateHuman } from '@/lib/dateUtils';
import { formatCurrency } from '@/lib/finance';

interface SiteLabourModalProps {
  visible: boolean;
  selectedDate: string;
  siteName: string;
  modalTrade: TradeKey | 'custom';
  modalShift: ShiftOptionValue;
  workerCounts: Record<string, string>;
  workerShiftCounts: LaborShiftDraft;
  workerRates: Record<string, string>;
  customWorkPresets?: CustomWorkPreset[];
  customWorkCounts?: Record<string, string>;
  customWorkShiftCounts?: LaborShiftDraft;
  customWorkRates?: Record<string, string>;
  rateEditorRoleKey: string | null;
  modalTotalWorkers: number;
  modalTotalWages: number;
  isSaving: boolean;
  isSaveDisabled?: boolean;
  onSelectTrade: (trade: TradeKey | 'custom') => void;
  onSelectShift: (shift: ShiftOptionValue) => void;
  onChangeWorkerCount: (roleKey: string, nextCount: number) => void;
  onToggleRateEditor: (roleKey: string | null) => void;
  onChangeWorkerRate: (roleKey: string, val: string) => void;
  onAddCustomWork?: (name: string, rate: string) => Promise<{ ok: boolean; error?: string }>;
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
  customWorkPresets = [],
  customWorkCounts = {},
  customWorkShiftCounts = {},
  customWorkRates = {},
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
  onAddCustomWork,
  onClose,
  onSave,
}: SiteLabourModalProps) {
  const theme = useTheme();
  const [newWorkName, setNewWorkName] = useState('');
  const [newWorkRate, setNewWorkRate] = useState('900');
  const [customWorkError, setCustomWorkError] = useState<string | null>(null);

  const isCustomTab = modalTrade === 'custom';
  const tradeConfig = !isCustomTab
    ? LABOR_TRADES.find((t) => t.key === modalTrade) || LABOR_TRADES[0]
    : null;
  const tradeRoles = tradeConfig
    ? WORKER_ROLES.filter((r) => tradeConfig.roleKeys.includes(r.key))
    : [];
  const gridItems = isCustomTab
    ? customWorkPresets.map((preset) => {
        const countForShift =
          modalShift === '1'
            ? parseInt(customWorkCounts[preset.key] || '0', 10) || 0
            : parseInt(customWorkShiftCounts[preset.key]?.[modalShift] || '0', 10) || 0;
        const rateNum = Number(customWorkRates[preset.key] ?? preset.defaultRate) || 0;
        return {
          key: preset.key,
          label: preset.name,
          count: countForShift,
          rate: rateNum,
        };
      })
    : tradeRoles.map((role) => {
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
        detail: `${parts.join(' · ')} @ ${formatCurrency(rateNum)}`,
        amount: Math.round((totals.shifts * rateNum + Number.EPSILON) * 100) / 100,
      });
    }
  });
  customWorkPresets.forEach((preset) => {
    const rateNum = Number(customWorkRates[preset.key] ?? preset.defaultRate) || 0;
    const totals = getDraftRoleTotals(
      customWorkCounts[preset.key] || '0',
      customWorkShiftCounts[preset.key]
    );
    if (totals.workers > 0) {
      const parts: string[] = [];
      const c1 = parseInt(customWorkCounts[preset.key] || '0', 10) || 0;
      if (c1 > 0) parts.push(`${c1} × 1 shift`);
      (['0.5', '1.5', '2'] as const).forEach((s) => {
        const cs = parseInt(customWorkShiftCounts[preset.key]?.[s] || '0', 10) || 0;
        if (cs > 0) parts.push(`${cs} × ${s} shifts`);
      });
      breakdown.push({
        key: preset.key,
        label: preset.name,
        detail: `${parts.join(' · ')} @ ${formatCurrency(rateNum)}`,
        amount: Math.round((totals.shifts * rateNum + Number.EPSILON) * 100) / 100,
      });
    }
  });

  const editingRole = rateEditorRoleKey
    ? WORKER_ROLES.find((r) => r.key === rateEditorRoleKey) ||
      (() => {
        const cp = customWorkPresets.find((p) => p.key === rateEditorRoleKey);
        return cp ? { key: cp.key, label: cp.name, defaultRate: cp.defaultRate } : null;
      })()
    : null;

  const handleCreateCustomWork = async () => {
    if (!onAddCustomWork) return;
    const res = await onAddCustomWork(newWorkName, newWorkRate);
    if (!res.ok) {
      setCustomWorkError(res.error || 'Unable to add work name');
      return;
    }
    setCustomWorkError(null);
    setNewWorkName('');
  };

  return (
    <BottomSheetModal
      visible={visible}
      title="Labour Attendance"
      subtitle={`${formatDateHuman(selectedDate)} • ${siteName}`}
      onClose={onClose}
      closeAccessibilityLabel="Close labour attendance modal"
      dismissible={!isSaving}
      dismissOnBackdropPress={!isSaving}
      confirmOnDismiss={!isSaveDisabled}
      maxHeight="88%"
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        className="max-h-110 my-sm"
        contentContainerStyle={{ gap: 10, paddingBottom: 8 }}
      >
        <AppTabs
          tabs={[
            ...LABOR_TRADES.map((trade) => ({ key: trade.key as TradeKey | 'custom', label: trade.label })),
            { key: 'custom' as const, label: 'Custom' },
          ]}
          activeKey={modalTrade}
          onSelect={onSelectTrade}
          variant="equal"
        />

        {gridItems.length > 0 ? (
          <LabourAttendanceGrid
            items={gridItems}
            shiftLabel={shiftLabel}
            disabled={isSaving}
            onChangeCount={onChangeWorkerCount}
            onPressRate={(roleKey) => onToggleRateEditor(rateEditorRoleKey === roleKey ? null : roleKey)}
          />
        ) : null}

        {isCustomTab && onAddCustomWork ? (
          <View className="bg-background rounded-md border border-border p-sm gap-xs">
            <Text variant="muted" className="font-bold text-heading">
              Add Reusable Work Name
            </Text>
            <View className="flex-row items-center gap-sm">
              <Input
                unstyled
                className="flex-1 h-10 px-smd rounded-sm border border-border bg-surface-muted text-foreground text-secondary font-medium"
                placeholder="e.g. Centering, Plastering"
                placeholderTextColor={theme.textMuted}
                value={newWorkName}
                onChangeText={(txt) => {
                  setNewWorkName(txt);
                  if (customWorkError) setCustomWorkError(null);
                }}
                maxLength={40}
                editable={!isSaving}
              />
              <Input
                unstyled
                className="w-19 h-10 px-sm rounded-sm border border-border bg-surface-muted text-foreground text-body font-bold text-center"
                placeholder="₹/day"
                placeholderTextColor={theme.textMuted}
                keyboardType="decimal-pad"
                value={newWorkRate}
                onChangeText={(txt) => setNewWorkRate(txt.replace(/[^0-9.]/g, ''))}
                editable={!isSaving}
              />
              <Pressable
                onPress={() => void handleCreateCustomWork()}
                disabled={isSaving}
                accessibilityRole="button"
                accessibilityLabel="Add custom work"
                className="w-10 h-10 rounded-sm bg-brand items-center justify-center active:opacity-pressed"
              >
                <Plus size={16} color={theme.onPrimary} />
              </Pressable>
            </View>
            {customWorkError ? (
              <Text variant="muted" className="text-error font-semibold">
                {customWorkError}
              </Text>
            ) : null}
          </View>
        ) : null}

        {editingRole ? (
          <View className="flex-row items-center gap-sm bg-surface rounded-md border border-brand px-smd py-xs">
            <Text variant="muted" className="flex-1 font-semibold text-foreground">
              {editingRole.label} Wage (₹/shift):
            </Text>
            <Input
              unstyled
              className="w-20 h-10 px-sm rounded-sm border border-border bg-surface-muted text-foreground text-body font-bold text-center"
              keyboardType="decimal-pad"
              value={
                editingRole.key.startsWith('custom:')
                  ? (customWorkRates[editingRole.key] ?? String(editingRole.defaultRate))
                  : (workerRates[editingRole.key] ?? String(editingRole.defaultRate))
              }
              onChangeText={(txt) => onChangeWorkerRate(editingRole.key, txt.replace(/[^0-9.]/g, ''))}
              selectTextOnFocus
              autoFocus
            />
            <Pressable
              onPress={() => onToggleRateEditor(null)}
              accessibilityRole="button"
              accessibilityLabel="Done editing wage rate"
              className="w-10 h-10 rounded-sm bg-brand items-center justify-center active:opacity-pressed"
            >
              <Check size={14} color={theme.onPrimary} />
            </Pressable>
          </View>
        ) : null}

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

      <View className="flex-row gap-sm pt-sm border-t border-border-subtle">
        <Button
          title="Cancel"
          variant="secondary"
          onPress={onClose}
          className="flex-1"
          disabled={isSaving}
        />
        <Button
          title="Save Attendance"
          loading={isSaving}
          loadingText="Saving..."
          onPress={onSave}
          className="flex-1"
          disabled={isSaving || isSaveDisabled}
        />
      </View>
    </BottomSheetModal>
  );
}
