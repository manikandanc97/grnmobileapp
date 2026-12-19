import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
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
  readCustomWorkEntries,
  normalizeCustomWorkName,
  makeCustomWorkKey,
  buildCustomWorkEntriesFromDraft,
  getCustomWorkShifts,
  getRecordRoleRateOrDefault,
  buildLaborPayload,
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  calculateTradeCost,
  getDraftShiftWorkerCountsForTrade,
  getDraftTradeWorkerCounts,
} from '@/lib/laborShifts';
import { getSiteCustomWorks, saveSiteCustomWorks } from '@/services/siteLabor';
import { ShiftOptionValue } from '@/components/labor/LabourShiftSelector';
import { SiteItem } from '@/types/dashboard';
import { getTodayLocalDateStr, formatDateHuman } from '@/lib/dateUtils';
import { stepSiteDate } from '@/lib/siteDetailsCalculations';
import { toast, createMutationAttemptId } from '@/lib/toast';
import { appDialog } from '@/lib/appDialog';
import { networkStatus } from '@/services/networkStatus';
import { offlineQueue } from '@/services/offlineQueue';
import { useAuth } from '@/providers/AuthProvider';
import {
  buildCustomWorkDraftFromRecord,
  useCustomWorkState,
} from '@/hooks/labor/useCustomWorkState';
import {
  buildAttendanceSnapshot,
  isAttendanceRatesValid,
  parseWholeInt,
  validateAttendanceForm,
} from '@/hooks/labor/attendanceFormValidation';

export { parseWholeInt };

interface UseLabourAttendanceFormParams {
  sites: SiteItem[];
  initialSiteId?: string;
  initialDate?: string;
  onSaved?: () => void;
}

export function useLabourAttendanceForm({
  sites,
  initialSiteId,
  initialDate,
  onSaved,
}: UseLabourAttendanceFormParams) {
  const [userSiteId, setUserSiteId] = useState<string>('');
  const selectedSiteId = useMemo(() => {
    if (userSiteId) return userSiteId;
    if (initialSiteId) return initialSiteId;
    const firstActive = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return firstActive?.id || sites[0]?.id || '';
  }, [userSiteId, initialSiteId, sites]);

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

  const { userId } = useAuth();
  const activeUserIdRef = useRef(userId);
  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)) {
      setSelectedDate(initialDate);
    }
  }, [initialDate, setSelectedDate]);

  const [activeTrade, setActiveTrade] = useState<TradeKey | 'custom'>('masonry');
  const [selectedShift, setSelectedShift] = useState<ShiftOptionValue>('1');
  const [rateEditorRoleKey, setRateEditorRoleKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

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
  const {
    customWorkPresets,
    setCustomWorkPresets,
    customWorkCounts,
    setCustomWorkCounts,
    customWorkRates,
    setCustomWorkRates,
    customWorkShiftCounts,
    setCustomWorkShiftCounts,
    applyCustomWorkDraft,
    updateCustomWorkShiftCount,
    resetCustomWorkCounts,
    persistCustomWorkRates,
  } = useCustomWorkState();
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);

  const hydrateForm = useCallback(async () => {
    if (!selectedSiteId) return;
    const savedWorks = await getSiteCustomWorks(selectedSiteId, activeUserIdRef.current).catch(() => []);
    if (labor) {
      const draft = readLaborShiftDraft(labor);
      const nextRates: Record<string, string> = {};
      WORKER_ROLES.forEach((role) => {
        nextRates[role.key] = String(getRecordRoleRateOrDefault(labor, role.key));
      });
      const nextLumpSum = readLumpSumEntries(labor);
      const customDraft = buildCustomWorkDraftFromRecord(savedWorks, labor);
      applyCustomWorkDraft(customDraft);
      setCounts(draft.counts);
      setShiftCounts(draft.extras);
      setRates(nextRates);
      setLumpSumEntries(nextLumpSum);
      setSelectedShift('1');
      setInitialSnapshot(
        buildAttendanceSnapshot(
          draft.counts,
          nextRates,
          draft.extras,
          nextLumpSum,
          customDraft.presets,
          customDraft.counts,
          customDraft.rates,
          customDraft.extras,
        ),
      );
    } else {
      const emptyDraft = readLaborShiftDraft(null);
      setCounts(emptyDraft.counts);
      setShiftCounts({});
      setLumpSumEntries({});
      setSelectedShift('1');
      const customDraft = buildCustomWorkDraftFromRecord(savedWorks, null);
      applyCustomWorkDraft(customDraft);
      let resolvedRates: Record<string, string> = {};
      WORKER_ROLES.forEach((role) => {
        resolvedRates[role.key] = String(role.defaultRate);
      });
      try {
        const recent = await getRecentRates();
        const nextRates: Record<string, string> = {};
        WORKER_ROLES.forEach((role) => {
          nextRates[role.key] = String(
            getRecordRoleRateOrDefault(null, role.key, recent as Record<string, unknown> | null),
          );
        });
        resolvedRates = nextRates;
        setRates(nextRates);
      } catch {
        // Keep default rates
      }
      setInitialSnapshot(
        buildAttendanceSnapshot(
          emptyDraft.counts,
          resolvedRates,
          {},
          {},
          customDraft.presets,
          customDraft.counts,
          customDraft.rates,
          customDraft.extras,
        ),
      );
    }
  }, [labor, selectedSiteId, getRecentRates, applyCustomWorkDraft]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      if (mountedRef.current) {
        void hydrateForm();
      }
    });
  }, [hydrateForm]);

  const hasChanges = useMemo(() => {
    if (!selectedSiteId || initialSnapshot === null) return false;
    return (
      buildAttendanceSnapshot(
        counts,
        rates,
        shiftCounts,
        lumpSumEntries,
        customWorkPresets,
        customWorkCounts,
        customWorkRates,
        customWorkShiftCounts,
      ) !== initialSnapshot
    );
  }, [
    selectedSiteId,
    initialSnapshot,
    counts,
    rates,
    shiftCounts,
    lumpSumEntries,
    customWorkPresets,
    customWorkCounts,
    customWorkRates,
    customWorkShiftCounts,
  ]);

  const confirmDiscardIfDirty = useCallback(
    (onProceed: () => void) => {
      if (!hasChanges) {
        onProceed();
        return;
      }
      appDialog.alert(
        'Unsaved Changes',
        'You have unsaved attendance changes. Discard them and continue?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: onProceed },
        ],
        'warning',
      );
    },
    [hasChanges],
  );

  const selectSite = useCallback(
    (nextSiteId: string) => {
      if (nextSiteId === selectedSiteId) return;
      confirmDiscardIfDirty(() => {
        setRateEditorRoleKey(null);
        setUserSiteId(nextSiteId);
      });
    },
    [selectedSiteId, confirmDiscardIfDirty],
  );

  const selectDate = useCallback(
    (nextDate: string) => {
      if (nextDate === selectedDate) return;
      confirmDiscardIfDirty(() => {
        setRateEditorRoleKey(null);
        setSelectedDate(nextDate);
      });
    },
    [selectedDate, confirmDiscardIfDirty, setSelectedDate],
  );

  const changeDate = (days: number) => {
    const nextDate = stepSiteDate(selectedDate, days, getTodayLocalDateStr());
    if (nextDate !== selectedDate) {
      selectDate(nextDate);
    }
  };

  const updateRoleShiftCount = (
    roleKey: string,
    shiftKey: '1' | '2' | '0.5' | '1.5',
    nextVal: number,
  ) => {
    const clamped = Math.max(0, Math.trunc(nextVal));
    if (roleKey.startsWith('custom:')) {
      updateCustomWorkShiftCount(roleKey, shiftKey, clamped);
      return;
    }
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

  const getRoleShiftCount = (
    roleKey: string,
    shiftKey: '1' | '2' | '0.5' | '1.5',
  ): number => {
    if (roleKey.startsWith('custom:')) {
      if (shiftKey === '1') return parseWholeInt(customWorkCounts[roleKey]);
      return parseWholeInt(customWorkShiftCounts[roleKey]?.[shiftKey]);
    }
    if (shiftKey === '1') return parseWholeInt(counts[roleKey]);
    return parseWholeInt(shiftCounts[roleKey]?.[shiftKey]);
  };

  const addCustomWork = async (
    rawName: string,
    rawRate: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!selectedSiteId) return { ok: false, error: 'Select a site first.' };
    const cleanName = normalizeCustomWorkName(rawName);
    if (!cleanName) return { ok: false, error: 'Enter a work name.' };
    const key = makeCustomWorkKey(cleanName);
    const builtInDup = WORKER_ROLES.some((r) => r.label.toLowerCase() === cleanName.toLowerCase());
    if (builtInDup) {
      return { ok: false, error: `${cleanName} is already a standard category.` };
    }
    if (customWorkPresets.some((p) => p.key === key)) {
      return { ok: false, error: `${cleanName} is already added.` };
    }
    const parsedRate = Number(rawRate || '0');
    if (!Number.isFinite(parsedRate) || parsedRate < 0) {
      return { ok: false, error: 'Enter a valid daily rate.' };
    }
    const nextPresets = [...customWorkPresets, { key, name: cleanName, defaultRate: parsedRate }];
    setCustomWorkPresets(nextPresets);
    setCustomWorkCounts((prev) => ({ ...prev, [key]: '0' }));
    setCustomWorkRates((prev) => ({ ...prev, [key]: String(parsedRate) }));
    setCustomWorkShiftCounts((prev) => ({ ...prev, [key]: {} }));
    await saveSiteCustomWorks(selectedSiteId, nextPresets, activeUserIdRef.current);
    return { ok: true };
  };

  const handleReset = () => {
    const emptyDraft = readLaborShiftDraft(null);
    setCounts(emptyDraft.counts);
    setShiftCounts({});
    setLumpSumEntries({});
    resetCustomWorkCounts();
    toast.info('Cleared', 'Attendance counts reset. Tap Save to persist.');
  };

  const previewRecord = useMemo(() => {
    try {
      const customEntries = buildCustomWorkEntriesFromDraft(
        customWorkPresets,
        customWorkCounts,
        customWorkRates,
        customWorkShiftCounts,
      );
      return buildLaborPayload(counts, rates, shiftCounts, lumpSumEntries, customEntries);
    } catch {
      return null;
    }
  }, [
    counts,
    rates,
    shiftCounts,
    lumpSumEntries,
    customWorkPresets,
    customWorkCounts,
    customWorkRates,
    customWorkShiftCounts,
  ]);

  const totalAllWorkers = useMemo(() => calculateRecordLaborCount(previewRecord), [previewRecord]);
  const totalAllCost = useMemo(() => calculateRecordLaborCost(previewRecord), [previewRecord]);

  const tradeWorkerCounts = useMemo(
    () =>
      getDraftTradeWorkerCounts({
        counts,
        shiftCounts,
        lumpSumEntries,
        customWorkPresets,
        customWorkCounts,
        customWorkShiftCounts,
      }),
    [
      counts,
      shiftCounts,
      lumpSumEntries,
      customWorkPresets,
      customWorkCounts,
      customWorkShiftCounts,
    ],
  );

  const activeTradeShiftCounts = useMemo(
    () =>
      getDraftShiftWorkerCountsForTrade({
        tradeKey: activeTrade,
        counts,
        shiftCounts,
        customWorkPresets,
        customWorkCounts,
        customWorkShiftCounts,
      }),
    [
      activeTrade,
      counts,
      shiftCounts,
      customWorkPresets,
      customWorkCounts,
      customWorkShiftCounts,
    ],
  );

  const isCustomTrade = activeTrade === 'custom';
  const currentTradeConfig = isCustomTrade
    ? { key: 'custom' as const, label: 'Custom Work', roleKeys: [] as string[], supportsLumpSum: false }
    : LABOR_TRADES.find((t) => t.key === activeTrade) || LABOR_TRADES[0];
  const currentTradeRoles = isCustomTrade
    ? []
    : WORKER_ROLES.filter((r) => currentTradeConfig.roleKeys.includes(r.key));
  const currentTradeCost = useMemo(() => {
    if (isCustomTrade) {
      return readCustomWorkEntries(previewRecord).reduce(
        (sum, cw) => sum + getCustomWorkShifts(cw) * cw.rate,
        0,
      );
    }
    return calculateTradeCost(previewRecord, currentTradeConfig.key as TradeKey);
  }, [isCustomTrade, previewRecord, currentTradeConfig.key]);

  const currentLumpSum: LumpSumEntry =
    (!isCustomTrade && lumpSumEntries[currentTradeConfig.key as TradeKey]) || {
      enabled: false,
      persons: 0,
      shift: '1',
      labourDays: 0,
      amount: 0,
    };

  const updateLumpSum = (patch: Partial<LumpSumEntry>) => {
    if (isCustomTrade) return;
    const tradeKey = currentTradeConfig.key as TradeKey;
    setLumpSumEntries((prev) => ({
      ...prev,
      [tradeKey]: {
        enabled: currentLumpSum.enabled,
        persons: currentLumpSum.persons,
        shift: currentLumpSum.shift,
        labourDays: currentLumpSum.labourDays,
        amount: currentLumpSum.amount,
        ...patch,
      },
    }));
  };

  const isValid = useMemo(
    () =>
      validateAttendanceForm(rates, lumpSumEntries) === null &&
      isAttendanceRatesValid(rates, customWorkRates),
    [rates, lumpSumEntries, customWorkRates],
  );

  const handleSave = async () => {
    if (savingRef.current || saving || !selectedSiteId || !hasChanges) return;

    const validationError = validateAttendanceForm(rates, lumpSumEntries);
    if (validationError) {
      appDialog.warning(validationError.title, validationError.message);
      return;
    }

    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId('attendance-save');
    savingRef.current = true;
    setSaving(true);
    try {
      const customEntries = buildCustomWorkEntriesFromDraft(
        customWorkPresets,
        customWorkCounts,
        customWorkRates,
        customWorkShiftCounts,
      );
      const payload = buildLaborPayload(counts, rates, shiftCounts, lumpSumEntries, customEntries);
      if (labor) {
        await editLabor(labor.id, payload);
      } else {
        await addLabor(payload);
      }
      await persistCustomWorkRates(selectedSiteId, startUserId);
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      setInitialSnapshot(
        buildAttendanceSnapshot(
          counts,
          rates,
          shiftCounts,
          lumpSumEntries,
          customWorkPresets,
          customWorkCounts,
          customWorkRates,
          customWorkShiftCounts,
        ),
      );
      const isOfflineSave =
        (labor && offlineQueue.consumeEnqueuedOffline(labor.id)) ||
        offlineQueue.consumeEnqueuedOffline(`${selectedSiteId}_${selectedDate}`) ||
        !networkStatus.getNetworkState().isConnected;
      toast.success(
        isOfflineSave ? 'Saved locally' : 'Attendance Saved',
        isOfflineSave
          ? 'Attendance will sync when online.'
          : `${formatDateHuman(selectedDate)} • ${totalAllWorkers} workers`,
        undefined,
        attemptId,
      );
      onSaved?.();
    } catch (err: unknown) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      const msg = err instanceof Error ? err.message : 'Failed to save attendance.';
      appDialog.error('Save Failed', msg);
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  return {
    selectedSiteId,
    setUserSiteId: selectSite,
    selectedDate,
    setSelectedDate: selectDate,
    labor,
    laborLoading,
    laborError,
    isCached,
    lastUpdated,
    refetch,
    activeTrade,
    setActiveTrade,
    selectedShift,
    setSelectedShift,
    rateEditorRoleKey,
    setRateEditorRoleKey,
    saving,
    rates,
    setRates,
    customWorkPresets,
    customWorkRates,
    setCustomWorkRates,
    addCustomWork,
    changeDate,
    updateRoleShiftCount,
    getRoleShiftCount,
    handleReset,
    handleSave,
    hasChanges,
    isValid,
    totalAllWorkers,
    totalAllCost,
    tradeWorkerCounts,
    activeTradeShiftCounts,
    currentTradeConfig,
    currentTradeRoles,
    currentTradeCost,
    currentLumpSum,
    updateLumpSum,
  };
}
