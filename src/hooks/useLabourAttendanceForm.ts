import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSiteLabor } from '@/hooks/useSiteLabor';
import {
  WORKER_ROLES,
  LABOR_TRADES,
  TradeKey,
  LaborShiftDraft,
  LumpSumEntriesMap,
  LumpSumEntry,
  CustomWorkPreset,
  readLaborShiftDraft,
  readLumpSumEntries,
  readCustomWorkEntries,
  readCustomWorkShiftDraft,
  mergeCustomWorkPresets,
  normalizeCustomWorkName,
  makeCustomWorkKey,
  buildCustomWorkEntriesFromDraft,
  getCustomWorkShifts,
  getRecordRoleRateOrDefault,
  buildLaborPayload,
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  calculateTradeCost,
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

export function parseWholeInt(val: string | undefined): number {
  const n = parseInt((val || '').replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

interface UseLabourAttendanceFormParams {
  sites: SiteItem[];
  initialSiteId?: string;
  initialDate?: string;
}

export function useLabourAttendanceForm({
  sites,
  initialSiteId,
  initialDate,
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
  const [customWorkPresets, setCustomWorkPresets] = useState<CustomWorkPreset[]>([]);
  const [customWorkCounts, setCustomWorkCounts] = useState<Record<string, string>>({});
  const [customWorkRates, setCustomWorkRates] = useState<Record<string, string>>({});
  const [customWorkShiftCounts, setCustomWorkShiftCounts] = useState<LaborShiftDraft>({});
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);

  const buildSnapshot = useCallback(
    (
      c: Record<string, string>,
      r: Record<string, string>,
      sc: LaborShiftDraft,
      ls: LumpSumEntriesMap,
      cwPresets: readonly CustomWorkPreset[] = customWorkPresets,
      cwCounts: Record<string, string> = customWorkCounts,
      cwRates: Record<string, string> = customWorkRates,
      cwExtras: LaborShiftDraft = customWorkShiftCounts
    ) => {
      try {
        const customEntries = buildCustomWorkEntriesFromDraft(cwPresets, cwCounts, cwRates, cwExtras);
        return JSON.stringify(buildLaborPayload(c, r, sc, ls, customEntries));
      } catch {
        return JSON.stringify({ c, r, sc, ls, cwCounts, cwRates, cwExtras });
      }
    },
    [customWorkPresets, customWorkCounts, customWorkRates, customWorkShiftCounts]
  );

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
      const customDraft = readCustomWorkShiftDraft(labor);
      const mergedPresets = mergeCustomWorkPresets(
        savedWorks,
        customDraft.entries.map((e) => ({ key: e.key, name: e.name, defaultRate: e.rate }))
      );
      const nextCustomCounts: Record<string, string> = {};
      const nextCustomRates: Record<string, string> = {};
      const nextCustomExtras: LaborShiftDraft = {};
      for (const preset of mergedPresets) {
        nextCustomCounts[preset.key] = customDraft.counts[preset.key] ?? '0';
        nextCustomRates[preset.key] = customDraft.rates[preset.key] ?? String(preset.defaultRate || 800);
        nextCustomExtras[preset.key] = customDraft.extras[preset.key] ?? {};
      }
      setCustomWorkPresets(mergedPresets);
      setCustomWorkCounts(nextCustomCounts);
      setCustomWorkRates(nextCustomRates);
      setCustomWorkShiftCounts(nextCustomExtras);
      setCounts(draft.counts);
      setShiftCounts(draft.extras);
      setRates(nextRates);
      setLumpSumEntries(nextLumpSum);
      setSelectedShift('1');
      setInitialSnapshot(
        buildSnapshot(
          draft.counts,
          nextRates,
          draft.extras,
          nextLumpSum,
          mergedPresets,
          nextCustomCounts,
          nextCustomRates,
          nextCustomExtras
        )
      );
    } else {
      const emptyDraft = readLaborShiftDraft(null);
      setCounts(emptyDraft.counts);
      setShiftCounts({});
      setLumpSumEntries({});
      setSelectedShift('1');
      const nextCustomCounts: Record<string, string> = {};
      const nextCustomRates: Record<string, string> = {};
      const nextCustomExtras: LaborShiftDraft = {};
      for (const preset of savedWorks) {
        nextCustomCounts[preset.key] = '0';
        nextCustomRates[preset.key] = String(preset.defaultRate || 800);
        nextCustomExtras[preset.key] = {};
      }
      setCustomWorkPresets(savedWorks);
      setCustomWorkCounts(nextCustomCounts);
      setCustomWorkRates(nextCustomRates);
      setCustomWorkShiftCounts(nextCustomExtras);
      let resolvedRates: Record<string, string> = {};
      WORKER_ROLES.forEach((role) => {
        resolvedRates[role.key] = String(role.defaultRate);
      });
      try {
        const recent = await getRecentRates();
        const nextRates: Record<string, string> = {};
        WORKER_ROLES.forEach((role) => {
          nextRates[role.key] = String(
            getRecordRoleRateOrDefault(null, role.key, recent as Record<string, unknown> | null)
          );
        });
        resolvedRates = nextRates;
        setRates(nextRates);
      } catch {
        // Keep default rates
      }
      setInitialSnapshot(
        buildSnapshot(
          emptyDraft.counts,
          resolvedRates,
          {},
          {},
          savedWorks,
          nextCustomCounts,
          nextCustomRates,
          nextCustomExtras
        )
      );
    }
  }, [labor, selectedSiteId, getRecentRates, buildSnapshot]);

  useEffect(() => {
    void hydrateForm();
  }, [hydrateForm]);

  const hasChanges = useMemo(() => {
    if (!selectedSiteId || initialSnapshot === null) return false;
    return (
      buildSnapshot(
        counts,
        rates,
        shiftCounts,
        lumpSumEntries,
        customWorkPresets,
        customWorkCounts,
        customWorkRates,
        customWorkShiftCounts
      ) !== initialSnapshot
    );
  }, [
    selectedSiteId,
    initialSnapshot,
    buildSnapshot,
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
        'warning'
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
    nextVal: number
  ) => {
    const clamped = Math.max(0, Math.trunc(nextVal));
    if (roleKey.startsWith('custom:')) {
      if (shiftKey === '1') {
        setCustomWorkCounts((prev) => ({ ...prev, [roleKey]: String(clamped) }));
      } else {
        setCustomWorkShiftCounts((prev) => ({
          ...prev,
          [roleKey]: {
            ...(prev[roleKey] || {}),
            [shiftKey]: String(clamped),
          },
        }));
      }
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
    shiftKey: '1' | '2' | '0.5' | '1.5'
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
    rawRate: string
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
    setCustomWorkCounts((prev) => Object.fromEntries(Object.keys(prev).map((k) => [k, '0'])));
    setCustomWorkShiftCounts({});
    toast.info('Cleared', 'Attendance counts reset. Tap Save to persist.');
  };

  const previewRecord = useMemo(() => {
    try {
      const customEntries = buildCustomWorkEntriesFromDraft(
        customWorkPresets,
        customWorkCounts,
        customWorkRates,
        customWorkShiftCounts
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
        0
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

  const handleSave = async () => {
    if (savingRef.current || saving || !selectedSiteId) return;

    // Validate all entered wage rates (do not silently convert cleared inputs into 0)
    for (const role of WORKER_ROLES) {
      const rawRate = (rates[role.key] ?? '').trim();
      if (!rawRate || !/^\d+(\.\d+)?$/.test(rawRate)) {
        appDialog.warning('Invalid Wage Rate', `Please enter a valid wage rate for ${role.label}.`);
        return;
      }
      const numRate = Number(rawRate);
      if (!Number.isFinite(numRate) || numRate < 0) {
        appDialog.warning('Invalid Wage Rate', `Wage rate for ${role.label} cannot be negative.`);
        return;
      }
    }

    // Validate lump sum entries
    for (const [tradeKey, ls] of Object.entries(lumpSumEntries)) {
      if (ls?.enabled) {
        if (!Number.isFinite(ls.amount) || ls.amount < 0) {
          appDialog.warning('Invalid Lump Sum', `Lump sum amount for ${tradeKey} cannot be negative.`);
          return;
        }
        if (!Number.isFinite(ls.labourDays) || ls.labourDays < 0) {
          appDialog.warning('Invalid Lump Sum', `Labour days for ${tradeKey} cannot be negative.`);
          return;
        }
      }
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
        customWorkShiftCounts
      );
      const payload = buildLaborPayload(counts, rates, shiftCounts, lumpSumEntries, customEntries);
      if (labor) {
        await editLabor(labor.id, payload);
      } else {
        await addLabor(payload);
      }
      if (customWorkPresets.length > 0) {
        const updatedPresets = customWorkPresets.map((p) => {
          const r = Number(customWorkRates[p.key] ?? p.defaultRate);
          return Number.isFinite(r) && r > 0 ? { ...p, defaultRate: r } : p;
        });
        setCustomWorkPresets(updatedPresets);
        await saveSiteCustomWorks(selectedSiteId, updatedPresets, startUserId);
      }
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      setInitialSnapshot(JSON.stringify(payload));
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
        attemptId
      );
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
    totalAllWorkers,
    totalAllCost,
    currentTradeConfig,
    currentTradeRoles,
    currentTradeCost,
    currentLumpSum,
    updateLumpSum,
  };
}
