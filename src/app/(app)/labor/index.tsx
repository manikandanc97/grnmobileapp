import React, { useState, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, Platform, KeyboardAvoidingView, ScrollView, BackHandler } from 'react-native';
import { router, useLocalSearchParams, usePathname, useFocusEffect } from 'expo-router';
import { BarChart3, Check } from 'lucide-react-native';
import { popPreviousRoute } from '@/lib/navigationHistory';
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
import { AppButton } from '@/components/ui/Button';
import { parseAppError } from '@/lib/errorHandler';
import { useSites } from '@/hooks/useSites';
import { useLabourAttendanceForm } from '@/hooks/useLabourAttendanceForm';
import { WORKER_ROLES } from '@/lib/laborShifts';
import { formatCurrency } from '@/lib/finance';
import { Colors, Spacing, Typography, Radius } from '@/constants/theme';

export default function LabourAttendanceScreen() {
  const params = useLocalSearchParams<{ siteId?: string; date?: string }>();
  const pathname = usePathname();
  const { sites, loading: sitesLoading, error: sitesError, refetch: refetchSites } = useSites();

  const handleBackNavigation = useCallback(() => {
    let target = popPreviousRoute(pathname);
    while (target === '/labor' || target === '/labor/weekly') {
      const next = popPreviousRoute(target);
      if (next === target) {
        target = '/(app)';
        break;
      }
      target = next;
    }
    if (params.siteId && (!target || target === '/(app)')) {
      target = `/(app)/sites/${params.siteId}`;
    }
    router.replace((target || '/(app)') as never);
    return true;
  }, [pathname, params.siteId]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', handleBackNavigation);
      return () => sub.remove();
    }, [handleBackNavigation]),
  );
  const activeSites = useMemo(() => sites.filter((s) => s.status !== 'Completed'), [sites]);
  const [showDatePicker, setShowDatePicker] = useState(false);

  const form = useLabourAttendanceForm({
    sites: activeSites,
    initialSiteId: params.siteId,
    initialDate: params.date,
  });

  const activeRateRole = form.rateEditorRoleKey
    ? WORKER_ROLES.find((r) => r.key === form.rateEditorRoleKey)
    : null;

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Labour Attendance"
        subtitle={form.labor ? 'Saved record • Edit anytime' : 'New daily entry'}
        showMenu={!params.siteId}
        showBack={Boolean(params.siteId)}
        onBack={handleBackNavigation}
        actionButton={
          <AppButton
            title="Weekly"
            variant="outline"
            size="compact"
            accessibilityLabel="Weekly Salary Report"
            icon={<BarChart3 size={14} color={Colors.light.brand} />}
            onPress={() =>
              router.push({
                pathname: '/(app)/labor/weekly',
                params: { siteId: form.selectedSiteId },
              } as never)
            }
          />
        }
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
          onAction={() => router.push('/(app)/sites')}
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
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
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
              <LabourAttendanceGrid
                items={form.currentTradeRoles.map((role) => {
                  const rawRate = form.rates[role.key];
                  const parsedRate = rawRate !== undefined && rawRate.trim() !== '' ? Number(rawRate) : NaN;
                  return {
                    key: role.key,
                    label: role.label,
                    count: form.getRoleShiftCount(role.key, form.selectedShift),
                    rate: Number.isFinite(parsedRate) ? parsedRate : 0,
                  };
                })}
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

              {activeRateRole && (
                <View style={styles.compactRateEditor}>
                  <Text style={styles.compactRateLabel}>
                    {activeRateRole.label} Wage (₹/shift):
                  </Text>
                  <TextInput
                    style={styles.compactRateInput}
                    keyboardType="decimal-pad"
                    value={form.rates[activeRateRole.key]}
                    onChangeText={(txt) => {
                      const cleaned = txt.replace(/[^0-9.]/g, '');
                      const dotIdx = cleaned.indexOf('.');
                      const sanitized =
                        dotIdx === -1
                          ? cleaned
                          : cleaned.slice(0, dotIdx + 1) + cleaned.slice(dotIdx + 1).replace(/\./g, '');
                      form.setRates((prev) => ({
                        ...prev,
                        [activeRateRole.key]: sanitized,
                      }));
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
                disabled={form.saving}
              />
            </>
          )}

          <View style={styles.tradeSummaryBanner}>
            <Text style={styles.tradeSummaryLabel}>{form.currentTradeConfig.label} Cost</Text>
            <Text style={styles.tradeSummaryValue}>{formatCurrency(form.currentTradeCost)}</Text>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      <LabourDailyFooter
        totalAllWorkers={form.totalAllWorkers}
        totalAllCost={form.totalAllCost}
        saving={form.saving}
        disabled={!form.selectedSiteId || !form.hasChanges}
        onReset={form.handleReset}
        onSave={form.handleSave}
      />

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
  weeklyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 38,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
  },
  weeklyBtnText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  loadingWrap: {
    padding: Spacing.md,
    gap: Spacing.md,
  },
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
  pressed: {
    opacity: 0.75,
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
    width: 72,
    height: 34,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceMuted,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.text,
  },
  compactRateDone: {
    width: 34,
    height: 34,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
