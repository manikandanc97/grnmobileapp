import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { AppTabs } from '@/components/ui/AppTabs';
import {
  BottomSheetModal,
  BottomSheetScrollView,
} from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { LabourAttendanceGrid } from '@/components/labor/LabourAttendanceGrid';
import { LabourShiftSelector, ShiftOptionValue, SHIFT_OPTIONS } from '@/components/labor/LabourShiftSelector';
import { LabourAttendanceSummary } from '@/components/labor/LabourAttendanceSummary';
import { IconSizes } from '@/constants/theme';
import {
  LABOR_TRADES,
  TradeKey,
  LaborShiftDraft,
  CustomWorkPreset,
  getDraftShiftWorkerCountsForTrade,
  getDraftTradeWorkerCounts,
} from '@/lib/laborShifts';
import { formatDateHuman } from '@/lib/dateUtils';
import { cn } from '@/lib/utils';
import { buildLabourGridAndBreakdown } from '@/components/sites/details/SiteLabourModalHelpers';
import {
  AddCustomWorkBar,
  WageRateEditorBar,
} from '@/components/sites/details/SiteLabourCustomAndRateBars';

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
  hasUnsavedChanges?: boolean;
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
  hasUnsavedChanges,
  onSelectTrade,
  onSelectShift,
  onChangeWorkerCount,
  onToggleRateEditor,
  onChangeWorkerRate,
  onAddCustomWork,
  onClose,
  onSave,
}: SiteLabourModalProps) {
  const { isCustomTab, gridItems, breakdown, editingRole } = buildLabourGridAndBreakdown({
    modalTrade,
    modalShift,
    workerCounts,
    workerShiftCounts,
    workerRates,
    customWorkPresets,
    customWorkCounts,
    customWorkShiftCounts,
    customWorkRates,
    rateEditorRoleKey,
  });

  const shiftLabel = SHIFT_OPTIONS.find((s) => s.value === modalShift)?.label || '1 Shift';
  const tradeWorkerCounts = React.useMemo(
    () =>
      getDraftTradeWorkerCounts({
        counts: workerCounts,
        shiftCounts: workerShiftCounts,
        customWorkPresets,
        customWorkCounts,
        customWorkShiftCounts,
      }),
    [workerCounts, workerShiftCounts, customWorkPresets, customWorkCounts, customWorkShiftCounts],
  );
  const activeTradeShiftCounts = React.useMemo(
    () =>
      getDraftShiftWorkerCountsForTrade({
        tradeKey: modalTrade,
        counts: workerCounts,
        shiftCounts: workerShiftCounts,
        customWorkPresets,
        customWorkCounts,
        customWorkShiftCounts,
      }),
    [modalTrade, workerCounts, workerShiftCounts, customWorkPresets, customWorkCounts, customWorkShiftCounts],
  );
  const isSubmitDisabled = isSaving || isSaveDisabled;
  const showMutedDisabled = isSubmitDisabled && !isSaving;

  const footer = (
    <View className="flex-row gap-smd">
      <Button
        title="Cancel"
        variant="outline"
        onPress={onClose}
        icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
        className="flex-1"
        disabled={isSaving}
      />
      <Button
        title="Save Attendance"
        loading={isSaving}
        loadingText="Saving..."
        onPress={onSave}
        icon={
          <AppIcon
            name="save"
            size={IconSizes.sm}
            tone={showMutedDisabled ? 'muted' : 'onPrimary'}
          />
        }
        className={cn(
          'flex-1',
          showMutedDisabled && 'bg-surface-muted border border-border opacity-100',
        )}
        textClassName={showMutedDisabled ? 'text-muted' : undefined}
        disabled={isSubmitDisabled}
      />
    </View>
  );

  return (
    <BottomSheetModal
      visible={visible}
      title="Labour Attendance"
      titleIcon={<AppIcon name="labour" size={IconSizes.md} tone="brand" />}
      subtitle={
        hasUnsavedChanges
          ? `${formatDateHuman(selectedDate)} • ${siteName} • Unsaved changes`
          : `${formatDateHuman(selectedDate)} • ${siteName}`
      }
      onClose={onClose}
      closeAccessibilityLabel="Close labour attendance modal"
      dismissible={!isSaving}
      dismissOnBackdropPress={!isSaving}
      confirmOnDismiss={hasUnsavedChanges ?? !isSaveDisabled}
      footer={footer}
      maxHeight="88%"
    >
      <BottomSheetScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        className="flex-initial my-sm"
        contentContainerStyle={{ gap: 10, paddingBottom: 8 }}
      >
        <AppTabs
          tabs={[
            ...LABOR_TRADES.map((trade) => {
              const count = tradeWorkerCounts[trade.key] ?? 0;
              return {
                key: trade.key as TradeKey | 'custom',
                label: trade.label,
                badge: count > 0 ? count : undefined,
                accessibilityLabel: count > 0 ? `${trade.label}, ${count} workers` : trade.label,
              };
            }),
            (() => {
              const customCount = tradeWorkerCounts.custom ?? 0;
              return {
                key: 'custom' as const,
                label: 'Custom',
                badge: customCount > 0 ? customCount : undefined,
                accessibilityLabel: customCount > 0 ? `Custom, ${customCount} workers` : 'Custom',
              };
            })(),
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
          <AddCustomWorkBar isSaving={isSaving} onAddCustomWork={onAddCustomWork} />
        ) : null}

        {editingRole ? (
          <WageRateEditorBar
            roleKey={editingRole.key}
            roleLabel={editingRole.label}
            defaultRate={editingRole.defaultRate}
            workerRates={workerRates}
            customWorkRates={customWorkRates}
            onChangeWorkerRate={onChangeWorkerRate}
            onDone={() => onToggleRateEditor(null)}
          />
        ) : null}

        <LabourShiftSelector
          selectedShift={modalShift}
          onSelectShift={onSelectShift}
          shiftCounts={activeTradeShiftCounts}
          disabled={isSaving}
        />

        <LabourAttendanceSummary
          totalWorkers={modalTotalWorkers}
          totalWages={modalTotalWages}
          breakdown={breakdown}
        />
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
}
