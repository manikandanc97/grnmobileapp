import React, { useState, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable, Platform, KeyboardAvoidingView, ScrollView } from 'react-native';
import { router, useLocalSearchParams, usePathname, useNavigation } from 'expo-router';
import { Check, Plus } from 'lucide-react-native';
import { Input } from '@/components/primitives/input';
import { navigateBack, safeNavigate, type StackNavigationLike } from '@/lib/navigationHistory';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { LabourAttendanceGrid } from '@/components/labor/LabourAttendanceGrid';
import { LabourShiftSelector, SHIFT_OPTIONS } from '@/components/labor/LabourShiftSelector';
import { LabourTopControls } from '@/components/labor/LabourTopControls';
import { LabourModeToggle, LabourLumpSumCard } from '@/components/labor/LabourLumpSumCard';
import { LabourDailyFooter } from '@/components/labor/LabourDailyFooter';
import { LabourDatePickerModal } from '@/components/labor/LabourDatePickerModal';
import { DailyLabourSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { parseAppError } from '@/lib/errorHandler';
import { useSites } from '@/hooks/useSites';
import { useLabourAttendanceForm } from '@/hooks/useLabourAttendanceForm';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { WORKER_ROLES } from '@/lib/laborShifts';
import { formatCurrency } from '@/lib/finance';
import { Colors, Spacing, Typography, Radius } from '@/constants/theme';

export default function LabourAttendanceScreen() {
  const params = useLocalSearchParams<{ siteId?: string; date?: string; from?: string }>();
  const pathname = usePathname();
  const navigation = useNavigation();
  const { sites, loading: sitesLoading, error: sitesError, refetch: refetchSites } = useSites();

  const activeSites = useMemo(() => sites.filter((s) => s.status !== 'Completed'), [sites]);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [newWorkName, setNewWorkName] = useState('');
  const [newWorkRate, setNewWorkRate] = useState('900');
  const [customWorkError, setCustomWorkError] = useState<string | null>(null);

  const handleReturnAfterSave = useCallback(() => {
    if (params.from === 'home') {
      navigateBack(
        router,
        pathname,
        '/(app)/(tabs)',
        navigation as unknown as StackNavigationLike,
      );
    }
  }, [params.from, pathname, navigation]);

  const form = useLabourAttendanceForm({
    sites: activeSites,
    initialSiteId: params.siteId,
    initialDate: params.date,
    onSaved: handleReturnAfterSave,
  });

  const { confirmDiscard } = useUnsavedChangesGuard({
    hasUnsavedChanges: form.hasChanges,
    isSubmitting: form.saving,
    message: 'You have unsaved attendance changes. Discard them and leave?',
  });

  const handleBackNavigation = useCallback(() => {
    const fallback =
      params.from === 'home'
        ? '/(app)/(tabs)'
        : params.siteId
          ? `/(app)/sites/${params.siteId}`
          : '/(app)';
    confirmDiscard(() =>
      navigateBack(router, pathname, fallback, navigation as unknown as StackNavigationLike),
    );
  }, [confirmDiscard, pathname, params.from, params.siteId, navigation]);

  const activeRateRole = form.rateEditorRoleKey
    ? WORKER_ROLES.find((r) => r.key === form.rateEditorRoleKey) ||
      (() => {
        const cp = form.customWorkPresets.find((p) => p.key === form.rateEditorRoleKey);
        return cp ? { key: cp.key, label: cp.name, defaultRate: cp.defaultRate } : null;
      })()
    : null;

  const isCustomTrade = form.activeTrade === 'custom';
  const gridItems = isCustomTrade
    ? form.customWorkPresets.map((preset) => {
        const rawRate = form.customWorkRates[preset.key];
        const parsedRate = rawRate !== undefined && rawRate.trim() !== '' ? Number(rawRate) : preset.defaultRate;
        return {
          key: preset.key,
          label: preset.name,
          count: form.getRoleShiftCount(preset.key, form.selectedShift),
          rate: Number.isFinite(parsedRate) ? parsedRate : 0,
        };
      })
    : form.currentTradeRoles.map((role) => {
        const rawRate = form.rates[role.key];
        const parsedRate = rawRate !== undefined && rawRate.trim() !== '' ? Number(rawRate) : NaN;
        return {
          key: role.key,
          label: role.label,
          count: form.getRoleShiftCount(role.key, form.selectedShift),
          rate: Number.isFinite(parsedRate) ? parsedRate : 0,
        };
      });

  const handleCreateCustomWork = async () => {
    const res = await form.addCustomWork(newWorkName, newWorkRate);
    if (!res.ok) {
      setCustomWorkError(res.error || 'Unable to add work name');
      return;
    }
    setCustomWorkError(null);
    setNewWorkName('');
  };

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Labour Attendance"
        subtitle={
          form.labor
            ? form.hasChanges
              ? 'Saved record • Unsaved changes'
              : 'Saved record • Up to date'
            : form.hasChanges
              ? 'Unsaved entry • Tap Save'
              : 'New daily entry'
        }
        showBack
        onBack={handleBackNavigation}
      />

      <LabourTopControls
        sites={activeSites}
        selectedSiteId={form.selectedSiteId}
        onSelectSite={form.setUserSiteId}
        selectedDate={form.selectedDate}
        onChangeDate={form.changeDate}
        onOpenDatePicker={() => setShowDatePicker(true)}
        activeTrade={form.activeTrade}
        onSelectTrade={form.setActiveTrade}
        tradeWorkerCounts={form.tradeWorkerCounts}
      />

      <OfflineIndicator
        lastUpdated={form.lastUpdated}
        onRetry={form.refetch}
        style={{ marginHorizontal: Spacing.md, marginTop: Spacing.sm }}
      />

      {(sitesLoading && activeSites.length === 0) || (form.laborLoading && !form.labor) ? (
        <DailyLabourSkeleton />
      ) : sitesError && sites.length === 0 ? (
        <ErrorState
          title="Unable to load sites"
          message={parseAppError(sitesError).message}
          onRetry={refetchSites}
        />
      ) : !sitesLoading && activeSites.length === 0 ? (
        <EmptyState
          title="No Active Sites"
          description="Create an active site to record daily labour attendance."
          actionLabel="Go to Sites"
          onAction={() => safeNavigate(router, '/(app)/sites')}
        />
      ) : form.laborError && !form.labor ? (
        <ErrorState
          title="Unable to load attendance"
          message={parseAppError(form.laborError).message}
          onRetry={form.refetch}
        />
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="none"
            automaticallyAdjustKeyboardInsets={false}
          >
          {form.currentTradeConfig.supportsLumpSum && (
            <LabourModeToggle
              enabled={form.currentLumpSum.enabled}
              onToggle={(enabled) => form.updateLumpSum({ enabled })}
            />
          )}

          {form.currentTradeConfig.supportsLumpSum && form.currentLumpSum.enabled ? (
            <LabourLumpSumCard
              tradeLabel={form.currentTradeConfig.label}
              entry={form.currentLumpSum}
              onUpdate={form.updateLumpSum}
            />
          ) : (
            <>
              {gridItems.length > 0 && (
                <LabourAttendanceGrid
                  items={gridItems}
                  shiftLabel={
                    SHIFT_OPTIONS.find((s) => s.value === form.selectedShift)?.label || '1 Shift'
                  }
                  disabled={form.saving}
                  onChangeCount={(roleKey, nextCount) =>
                    form.updateRoleShiftCount(roleKey, form.selectedShift, nextCount)
                  }
                  onPressRate={(roleKey) =>
                    form.setRateEditorRoleKey((prev) => (prev === roleKey ? null : roleKey))
                  }
                />
              )}

              {isCustomTrade && (
                <View style={styles.customWorkCard}>
                  <Text style={styles.customWorkTitle}>Add Reusable Work Name</Text>
                  <View style={styles.customWorkRow}>
                    <Input
                      unstyled
                      style={[styles.compactRateInput, styles.customWorkNameInput]}
                      placeholder="e.g. Centering, Plastering"
                      placeholderTextColor={Colors.light.textMuted}
                      value={newWorkName}
                      onChangeText={(txt) => {
                        setNewWorkName(txt);
                        if (customWorkError) setCustomWorkError(null);
                      }}
                      maxLength={40}
                      editable={!form.saving}
                    />
                    <Input
                      unstyled
                      style={[styles.compactRateInput, { width: 76 }]}
                      placeholder="₹/day"
                      placeholderTextColor={Colors.light.textMuted}
                      keyboardType="decimal-pad"
                      value={newWorkRate}
                      onChangeText={(txt) => setNewWorkRate(txt.replace(/[^0-9.]/g, ''))}
                      editable={!form.saving}
                    />
                    <Pressable
                      onPress={() => void handleCreateCustomWork()}
                      disabled={form.saving}
                      accessibilityLabel="Add custom work"
                      style={styles.compactRateDone}
                    >
                      <Plus size={16} color={Colors.light.onPrimary} />
                    </Pressable>
                  </View>
                  {customWorkError ? (
                    <Text style={styles.customWorkError}>{customWorkError}</Text>
                  ) : null}
                </View>
              )}

              {activeRateRole && (
                <View style={styles.compactRateEditor}>
                  <Text style={styles.compactRateLabel}>
                    {activeRateRole.label} Wage (₹/shift):
                  </Text>
                  <Input
                    unstyled
                    style={styles.compactRateInput}
                    keyboardType="decimal-pad"
                    value={
                      activeRateRole.key.startsWith('custom:')
                        ? (form.customWorkRates[activeRateRole.key] ?? String(activeRateRole.defaultRate))
                        : form.rates[activeRateRole.key]
                    }
                    onChangeText={(txt) => {
                      const cleaned = txt.replace(/[^0-9.]/g, '');
                      const dotIdx = cleaned.indexOf('.');
                      const sanitized =
                        dotIdx === -1
                          ? cleaned
                          : cleaned.slice(0, dotIdx + 1) + cleaned.slice(dotIdx + 1).replace(/\./g, '');
                      if (activeRateRole.key.startsWith('custom:')) {
                        form.setCustomWorkRates((prev) => ({
                          ...prev,
                          [activeRateRole.key]: sanitized,
                        }));
                      } else {
                        form.setRates((prev) => ({
                          ...prev,
                          [activeRateRole.key]: sanitized,
                        }));
                      }
                    }}
                    selectTextOnFocus
                    autoFocus
                  />
                  <Pressable
                    onPress={() => form.setRateEditorRoleKey(null)}
                    style={styles.compactRateDone}
                  >
                    <Check size={14} color={Colors.light.onPrimary} />
                  </Pressable>
                </View>
              )}

              <LabourShiftSelector
                selectedShift={form.selectedShift}
                onSelectShift={form.setSelectedShift}
                shiftCounts={form.activeTradeShiftCounts}
                disabled={form.saving}
              />
            </>
          )}

          <View style={styles.tradeSummaryBanner}>
            <Text style={styles.tradeSummaryLabel}>{form.currentTradeConfig.label} Cost</Text>
            <Text style={styles.tradeSummaryValue}>{formatCurrency(form.currentTradeCost)}</Text>
          </View>
          </ScrollView>
          <LabourDailyFooter
            totalAllWorkers={form.totalAllWorkers}
            totalAllCost={form.totalAllCost}
            saving={form.saving}
            disabled={!form.selectedSiteId || !form.hasChanges || !form.isValid}
            onReset={form.handleReset}
            onSave={form.handleSave}
          />
        </KeyboardAvoidingView>
      )}

      <LabourDatePickerModal
        visible={showDatePicker}
        selectedDate={form.selectedDate}
        onSelectDate={form.setSelectedDate}
        onClose={() => setShowDatePicker(false)}
      />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
    gap: Spacing.sm + 4,
    paddingBottom: Spacing.xl,
  },
  tradeSummaryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.brandBg,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
  },
  tradeSummaryLabel: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  tradeSummaryValue: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  compactRateEditor: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.brand,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  compactRateLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.text,
  },
  compactRateInput: {
    width: 78,
    height: 40,
    paddingVertical: 0,
    paddingHorizontal: 8,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceMuted,
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.text,
  },
  compactRateDone: {
    width: 40,
    height: 40,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customWorkCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.sm,
    gap: 6,
  },
  customWorkTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.text,
  },
  customWorkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  customWorkNameInput: {
    flex: 1,
    width: undefined,
    textAlign: 'left',
    paddingHorizontal: 10,
    fontSize: 13,
    fontWeight: '500',
  },
  customWorkError: {
    fontSize: 11,
    color: Colors.light.error,
    fontWeight: '600',
  },
});
