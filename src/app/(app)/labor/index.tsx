import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  ScrollView,
  Modal,
  Platform,
  Alert,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  RotateCcw,
  CheckCircle2,
  BarChart3,
  Check,
} from 'lucide-react-native';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { LabourAttendanceGrid } from '@/components/labor/LabourAttendanceGrid';
import { LabourShiftSelector, ShiftOptionValue, SHIFT_OPTIONS } from '@/components/labor/LabourShiftSelector';
import { Money } from '@/components/ui/Money';
import { Button } from '@/components/ui/Button';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { parseAppError } from '@/lib/errorHandler';
import { useSites } from '@/hooks/useSites';
import { useSiteLabor } from '@/hooks/useSiteLabor';
import {
  WORKER_ROLES,
  LABOR_TRADES,
  TradeKey,
  LaborShiftDraft,
  LumpSumEntriesMap,
  LumpSumEntry,
  readLaborShiftDraft,
  readLumpSumEntries,
  buildLaborPayload,
  getDraftRoleTotals,
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  calculateTradeCost,
} from '@/lib/laborShifts';
import { formatCurrency } from '@/lib/finance';
import { Colors, Spacing, Typography, Radius, Shadows, TouchTargets } from '@/constants/theme';
import { toast } from '@/lib/toast';

function getTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateHuman(dateStr: string) {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dateObj = new Date(y, m - 1, d);
  return dateObj.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function parseWholeInt(val: string | undefined): number {
  const n = parseInt((val || '').replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export default function LabourAttendanceScreen() {
  const params = useLocalSearchParams<{ siteId?: string; date?: string }>();
  const { sites, loading: sitesLoading, error: sitesError, refetch: refetchSites } = useSites();

  const [userSiteId, setUserSiteId] = useState<string>('');
  const selectedSiteId = useMemo(() => {
    if (userSiteId) return userSiteId;
    if (params.siteId) return params.siteId;
    const firstActive = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return firstActive?.id || sites[0]?.id || '';
  }, [userSiteId, params.siteId, sites]);

  const {
    selectedDate,
    setSelectedDate,
    labor,
    loading: laborLoading,
    error: laborError,
    isCached,
    lastUpdated,
    refetch,
    addLabor,
    editLabor,
    getRecentRates,
  } = useSiteLabor(selectedSiteId);

  useEffect(() => {
    if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
      setSelectedDate(params.date);
    }
  }, [params.date, setSelectedDate]);

  const [activeTrade, setActiveTrade] = useState<TradeKey>('masonry');
  const [selectedShift, setSelectedShift] = useState<ShiftOptionValue>('1');
  const [rateEditorRoleKey, setRateEditorRoleKey] = useState<string | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [saving, setSaving] = useState(false);

  const [counts, setCounts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    WORKER_ROLES.forEach((r) => {
      init[r.key] = '0';
    });
    return init;
  });

  const [rates, setRates] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    WORKER_ROLES.forEach((r) => {
      init[r.key] = String(r.defaultRate);
    });
    return init;
  });

  const [shiftCounts, setShiftCounts] = useState<LaborShiftDraft>({});
  const [lumpSumEntries, setLumpSumEntries] = useState<LumpSumEntriesMap>({});

  // Hydrate form from saved record or recent rates
  const hydrateForm = useCallback(async () => {
    if (!selectedSiteId) return;
    if (labor) {
      const draft = readLaborShiftDraft(labor);
      const nextRates: Record<string, string> = {};
      WORKER_ROLES.forEach((role) => {
        nextRates[role.key] = String((labor as Record<string, unknown>)[role.rateKey] ?? role.defaultRate);
      });
      setCounts(draft.counts);
      setShiftCounts(draft.extras);
      setRates(nextRates);
      setLumpSumEntries(readLumpSumEntries(labor));
      setSelectedShift('1');
    } else {
      const emptyDraft = readLaborShiftDraft(null);
      setCounts(emptyDraft.counts);
      setShiftCounts({});
      setLumpSumEntries({});
      setSelectedShift('1');
      try {
        const recent = await getRecentRates();
        const nextRates: Record<string, string> = {};
        WORKER_ROLES.forEach((role) => {
          nextRates[role.key] = String(
            (recent as Record<string, unknown> | null)?.[role.rateKey] ?? role.defaultRate
          );
        });
        setRates(nextRates);
      } catch {
        // Keep default rates
      }
    }
  }, [labor, selectedSiteId, getRecentRates]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void hydrateForm();
  }, [hydrateForm]);

  const changeDate = (days: number) => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + days);
    const ny = dt.getFullYear();
    const nm = String(dt.getMonth() + 1).padStart(2, '0');
    const nd = String(dt.getDate()).padStart(2, '0');
    const nextDate = `${ny}-${nm}-${nd}`;
    if (days > 0 && nextDate > getTodayStr()) return;
    setSelectedDate(nextDate);
  };

  // Update count for a specific role & shift
  const updateRoleShiftCount = (roleKey: string, shiftKey: '1' | '2' | '0.5' | '1.5', nextVal: number) => {
    const clamped = Math.max(0, Math.trunc(nextVal));
    if (shiftKey === '1') {
      setCounts((prev) => ({ ...prev, [roleKey]: String(clamped) }));
    } else {
      setShiftCounts((prev) => ({
        ...prev,
        [roleKey]: {
          ...(prev[roleKey] || {}),
          [shiftKey]: String(clamped),
        },
      }));
    }
  };

  const getRoleShiftCount = (roleKey: string, shiftKey: '1' | '2' | '0.5' | '1.5'): number => {
    if (shiftKey === '1') return parseWholeInt(counts[roleKey]);
    return parseWholeInt(shiftCounts[roleKey]?.[shiftKey]);
  };

  const handleReset = () => {
    const emptyDraft = readLaborShiftDraft(null);
    setCounts(emptyDraft.counts);
    setShiftCounts({});
    setLumpSumEntries({});
    toast.info('Cleared', 'Attendance counts reset. Tap Save to persist.');
  };

  // Live preview record for calculations
  const previewRecord = useMemo(() => {
    try {
      return buildLaborPayload(counts, rates, shiftCounts, lumpSumEntries);
    } catch {
      return null;
    }
  }, [counts, rates, shiftCounts, lumpSumEntries]);

  const totalAllWorkers = useMemo(() => calculateRecordLaborCount(previewRecord), [previewRecord]);
  const totalAllCost = useMemo(() => calculateRecordLaborCost(previewRecord), [previewRecord]);

  const currentTradeConfig = LABOR_TRADES.find((t) => t.key === activeTrade)!;
  const currentTradeRoles = WORKER_ROLES.filter((r) => currentTradeConfig.roleKeys.includes(r.key));
  const currentTradeCost = useMemo(
    () => calculateTradeCost(previewRecord, activeTrade),
    [previewRecord, activeTrade]
  );

  const currentLumpSum: LumpSumEntry = lumpSumEntries[activeTrade] || {
    enabled: false,
    persons: 0,
    shift: '1',
    labourDays: 0,
    amount: 0,
  };

  const updateLumpSum = (patch: Partial<LumpSumEntry>) => {
    setLumpSumEntries((prev) => ({
      ...prev,
      [activeTrade]: {
        enabled: currentLumpSum.enabled,
        persons: currentLumpSum.persons,
        shift: currentLumpSum.shift,
        labourDays: currentLumpSum.labourDays,
        amount: currentLumpSum.amount,
        ...patch,
      },
    }));
  };

  const handleSave = async () => {
    if (saving || !selectedSiteId) return;
    setSaving(true);
    try {
      const payload = buildLaborPayload(counts, rates, shiftCounts, lumpSumEntries);
      if (labor) {
        await editLabor(labor.id, payload);
      } else {
        await addLabor(payload);
      }
      toast.success('Attendance Saved', `${formatDateHuman(selectedDate)} • ${totalAllWorkers} workers`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save attendance.';
      Alert.alert('Save Failed', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Labour Attendance"
        subtitle={labor ? 'Saved record • Edit anytime' : 'New daily entry'}
        showMenu={!params.siteId}
        showBack={Boolean(params.siteId)}
        actionButton={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Weekly Salary Report"
            onPress={() =>
              router.push({
                pathname: '/(app)/labor/weekly',
                params: { siteId: selectedSiteId },
              } as never)
            }
            style={({ pressed }) => [styles.weeklyBtn, pressed && styles.pressed]}
          >
            <BarChart3 size={15} color={Colors.light.brand} />
            <Text style={styles.weeklyBtnText}>Weekly</Text>
          </Pressable>
        }
      />

      {/* Top Site + Date Controls */}
      <View style={styles.topControls}>
        <SiteSelectorBar
          sites={sites}
          selectedSiteId={selectedSiteId}
          onSelectSite={setUserSiteId}
        />

        <View style={styles.dateRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous day"
            onPress={() => changeDate(-1)}
            style={styles.dateArrow}
          >
            <ChevronLeft size={18} color={Colors.light.brand} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Select date"
            onPress={() => setShowDatePicker(true)}
            style={styles.dateCenter}
          >
            <CalendarIcon size={15} color={Colors.light.brand} />
            <Text style={styles.dateText}>
              {selectedDate === getTodayStr() ? `Today • ${formatDateHuman(selectedDate)}` : formatDateHuman(selectedDate)}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next day"
            disabled={selectedDate >= getTodayStr()}
            onPress={() => changeDate(1)}
            style={[styles.dateArrow, selectedDate >= getTodayStr() && styles.dateArrowDisabled]}
          >
            <ChevronRight
              size={18}
              color={selectedDate >= getTodayStr() ? Colors.light.textMuted : Colors.light.brand}
            />
          </Pressable>
        </View>
      </View>

      {/* Trade Tabs */}
      <View style={styles.tradeTabsWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tradeTabsContent}
        >
          {LABOR_TRADES.map((trade) => {
            const active = trade.key === activeTrade;
            return (
              <Pressable
                key={trade.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setActiveTrade(trade.key)}
                style={[styles.tradeTab, active && styles.tradeTabActive]}
              >
                <Text style={[styles.tradeTabText, active && styles.tradeTabTextActive]}>
                  {trade.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {isCached && (
        <OfflineIndicator
          lastUpdated={lastUpdated}
          onRetry={refetch}
          style={{ marginHorizontal: Spacing.md, marginTop: Spacing.sm }}
        />
      )}

      {sitesLoading || (laborLoading && !labor) ? (
        <View style={styles.loadingWrap}>
          <LoadingSkeleton type="card" height={110} />
          <LoadingSkeleton type="card" height={110} />
          <LoadingSkeleton type="card" height={110} />
        </View>
      ) : sitesError && sites.length === 0 ? (
        <ErrorState
          title="Unable to load sites"
          message={parseAppError(sitesError).message}
          onRetry={refetchSites}
        />
      ) : laborError && !labor ? (
        <ErrorState
          title="Unable to load attendance"
          message={parseAppError(laborError).message}
          onRetry={refetch}
        />
      ) : (
        <KeyboardAwareScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          enableOnAndroid
          extraScrollHeight={Platform.OS === 'ios' ? 40 : 80}
          keyboardShouldPersistTaps="handled"
        >
          {/* Lump Sum vs Wage Rate Toggle for Electrical, Plumbing, Carpenter, Others */}
          {currentTradeConfig.supportsLumpSum && (
            <View style={styles.modeToggleCard}>
              <Text style={styles.modeToggleLabel}>Entry Mode</Text>
              <View style={styles.modeTogglePills}>
                <Pressable
                  onPress={() => updateLumpSum({ enabled: false })}
                  style={[styles.modePill, !currentLumpSum.enabled && styles.modePillActive]}
                >
                  <Text
                    style={[styles.modePillText, !currentLumpSum.enabled && styles.modePillTextActive]}
                  >
                    Wage Rate
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => updateLumpSum({ enabled: true })}
                  style={[styles.modePill, currentLumpSum.enabled && styles.modePillActive]}
                >
                  <Text
                    style={[styles.modePillText, currentLumpSum.enabled && styles.modePillTextActive]}
                  >
                    Lump Sum
                  </Text>
                </Pressable>
              </View>
            </View>
          )}

          {currentTradeConfig.supportsLumpSum && currentLumpSum.enabled ? (
            <View style={styles.lumpSumCard}>
              <Text style={styles.lumpSumTitle}>
                {currentTradeConfig.label} — Lump Sum Entry
              </Text>
              <Text style={styles.lumpSumHint}>
                Manual lump sum amount is used for {currentTradeConfig.label}. Wage-rate counts are excluded to prevent double counting.
              </Text>

              <View style={styles.lumpFieldRow}>
                <View style={styles.lumpField}>
                  <Text style={styles.lumpLabel}>Persons</Text>
                  <TextInput
                    style={styles.lumpInput}
                    keyboardType="number-pad"
                    value={String(currentLumpSum.persons || '')}
                    placeholder="0"
                    onChangeText={(txt) => updateLumpSum({ persons: parseWholeInt(txt) })}
                  />
                </View>
                <View style={styles.lumpField}>
                  <Text style={styles.lumpLabel}>Shift Details</Text>
                  <TextInput
                    style={styles.lumpInput}
                    value={currentLumpSum.shift}
                    placeholder="e.g. 1"
                    onChangeText={(txt) => updateLumpSum({ shift: txt })}
                  />
                </View>
              </View>

              <View style={styles.lumpFieldRow}>
                <View style={styles.lumpField}>
                  <Text style={styles.lumpLabel}>Labour Days</Text>
                  <TextInput
                    style={styles.lumpInput}
                    keyboardType="decimal-pad"
                    value={currentLumpSum.labourDays ? String(currentLumpSum.labourDays) : ''}
                    placeholder="0"
                    onChangeText={(txt) => {
                      const n = parseFloat(txt.replace(/[^0-9.]/g, ''));
                      updateLumpSum({ labourDays: Number.isFinite(n) ? n : 0 });
                    }}
                  />
                </View>
                <View style={styles.lumpField}>
                  <Text style={styles.lumpLabel}>Amount (₹)</Text>
                  <TextInput
                    style={styles.lumpInput}
                    keyboardType="decimal-pad"
                    value={currentLumpSum.amount ? String(currentLumpSum.amount) : ''}
                    placeholder="0"
                    onChangeText={(txt) => {
                      const n = parseFloat(txt.replace(/[^0-9.]/g, ''));
                      updateLumpSum({ amount: Number.isFinite(n) ? n : 0 });
                    }}
                  />
                </View>
              </View>
            </View>
          ) : (
            <>
              {/* Compact 3-Column / Trade Grid */}
              <LabourAttendanceGrid
                items={currentTradeRoles.map((role) => ({
                  key: role.key,
                  label: role.label,
                  count: getRoleShiftCount(role.key, selectedShift),
                  rate: Number(rates[role.key] || role.defaultRate) || 0,
                }))}
                shiftLabel={SHIFT_OPTIONS.find((s) => s.value === selectedShift)?.label || '1 Shift'}
                disabled={saving}
                onChangeCount={(roleKey, nextCount) =>
                  updateRoleShiftCount(roleKey, selectedShift, nextCount)
                }
                onPressRate={(roleKey) =>
                  setRateEditorRoleKey((prev) => (prev === roleKey ? null : roleKey))
                }
              />

              {/* Compact Rate Editor */}
              {rateEditorRoleKey && (() => {
                const role = WORKER_ROLES.find((r) => r.key === rateEditorRoleKey);
                if (!role) return null;
                return (
                  <View style={styles.compactRateEditor}>
                    <Text style={styles.compactRateLabel}>{role.label} Wage (₹/shift):</Text>
                    <TextInput
                      style={styles.compactRateInput}
                      keyboardType="decimal-pad"
                      value={rates[role.key]}
                      onChangeText={(txt) =>
                        setRates((prev) => ({ ...prev, [role.key]: txt.replace(/[^0-9.]/g, '') }))
                      }
                      selectTextOnFocus
                      autoFocus
                    />
                    <Pressable
                      onPress={() => setRateEditorRoleKey(null)}
                      style={styles.compactRateDone}
                    >
                      <Check size={14} color={Colors.light.onPrimary} />
                    </Pressable>
                  </View>
                );
              })()}

              {/* Shared Shift Selector */}
              <LabourShiftSelector
                selectedShift={selectedShift}
                onSelectShift={setSelectedShift}
                disabled={saving}
              />
            </>
          )}

          {/* Trade Subtotal */}
          <View style={styles.tradeSummaryBanner}>
            <Text style={styles.tradeSummaryLabel}>{currentTradeConfig.label} Cost</Text>
            <Text style={styles.tradeSummaryValue}>{formatCurrency(currentTradeCost)}</Text>
          </View>
        </KeyboardAwareScrollView>
      )}

      {/* Sticky Bottom Summary & Actions */}
      <View style={styles.footer}>
        <View style={styles.footerSummary}>
          <View>
            <Text style={styles.footerLabel}>Total Workers</Text>
            <Text style={styles.footerValue}>{totalAllWorkers} Persons</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.footerLabel}>Total Daily Wages</Text>
            <Money amount={totalAllCost} style={styles.footerCost} />
          </View>
        </View>
        <View style={styles.footerActions}>
          <Button
            title="Reset"
            variant="outline"
            onPress={handleReset}
            icon={<RotateCcw size={16} color={Colors.light.brand} />}
            style={styles.resetBtn}
            disabled={saving}
          />
          <Button
            title={saving ? 'Saving...' : 'Save Attendance'}
            onPress={handleSave}
            loading={saving}
            icon={<CheckCircle2 size={16} color={Colors.light.onPrimary} />}
            style={styles.saveBtn}
            disabled={saving || !selectedSiteId}
          />
        </View>
      </View>

      {/* Date Picker Modal */}
      <Modal
        visible={showDatePicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDatePicker(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.datePickerCard}>
            <DateTimePicker
              mode="single"
              date={dayjs(selectedDate).toDate()}
              maxDate={new Date()}
              onChange={(params) => {
                if (params.date) {
                  const d = dayjs(params.date).format('YYYY-MM-DD');
                  setSelectedDate(d);
                  setShowDatePicker(false);
                }
              }}
              styles={datePickerStyles}
            />
            <Button title="Close" variant="outline" onPress={() => setShowDatePicker(false)} />
          </View>
        </View>
      </Modal>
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
  topControls: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    gap: Spacing.sm,
    backgroundColor: Colors.light.background,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    height: 44,
    paddingHorizontal: 4,
  },
  dateArrow: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.sm,
  },
  dateArrowDisabled: {
    opacity: 0.4,
  },
  dateCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dateText: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
  },
  tradeTabsWrap: {
    marginTop: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  tradeTabsContent: {
    paddingHorizontal: Spacing.md,
    gap: 6,
    paddingVertical: 8,
  },
  tradeTab: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surfaceMuted,
  },
  tradeTabActive: {
    backgroundColor: Colors.light.brand,
  },
  tradeTabText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  tradeTabTextActive: {
    color: Colors.light.onPrimary,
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
  shiftCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: Spacing.sm + 4,
    borderWidth: 1,
    borderColor: Colors.light.border,
    ...Shadows.sm,
  },
  shiftHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  shiftLabel: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
  },
  extraShiftToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.brandBg,
  },
  extraShiftToggleText: {
    ...Typography.caption,
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.brand,
  },
  shiftPillsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  shiftPill: {
    flex: 1,
    height: 38,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shiftPillActive: {
    backgroundColor: Colors.light.brand,
    borderColor: Colors.light.brand,
  },
  shiftPillText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.text,
  },
  shiftPillTextActive: {
    color: Colors.light.onPrimary,
  },
  cardsList: {
    gap: 10,
  },
  workerCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    gap: 12,
    ...Shadows.sm,
  },
  workerCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  workerLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  workerInfo: {
    flex: 1,
    gap: 4,
  },
  workerTitle: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  rateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratePrefix: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  rateInput: {
    minWidth: 56,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.xs,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceMuted,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
  },
  rateSuffix: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  workerWageCol: {
    alignItems: 'flex-end',
  },
  workerWageValue: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  workerShiftSub: {
    ...Typography.caption,
    fontSize: 11,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  singleStepperWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  singleShiftBadge: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
    backgroundColor: Colors.light.brandBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    width: TouchTargets.min,
    height: TouchTargets.min,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countInput: {
    width: 60,
    height: TouchTargets.min,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceMuted,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
  },
  bothRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  bothCol: {
    flex: 1,
    gap: 4,
    alignItems: 'center',
  },
  bothLabel: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  stepBtnCompact: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countInputCompact: {
    width: 44,
    height: 36,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceMuted,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.text,
  },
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
  footer: {
    backgroundColor: Colors.light.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    gap: 10,
  },
  footerSummary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  footerValue: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  footerCost: {
    ...Typography.sectionTitle,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  footerActions: {
    flexDirection: 'row',
    gap: 10,
  },
  resetBtn: {
    flex: 1,
  },
  saveBtn: {
    flex: 2,
  },
  pressed: {
    opacity: 0.75,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  datePickerCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.xl,
    padding: Spacing.md,
    gap: Spacing.sm,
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
