import { useState, useEffect, useMemo, useCallback } from 'react';
import { Alert } from 'react-native';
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
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  calculateTradeCost,
} from '@/lib/laborShifts';
import { ShiftOptionValue } from '@/components/labor/LabourShiftSelector';
import { SiteItem } from '@/types/dashboard';
import { getTodayLocalDateStr, formatDateHuman } from '@/lib/dateUtils';
import { stepSiteDate } from '@/lib/siteDetailsCalculations';
import { toast } from '@/lib/toast';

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

  useEffect(() => {
    if (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)) {
      setSelectedDate(initialDate);
    }
  }, [initialDate, setSelectedDate]);

  const [activeTrade, setActiveTrade] = useState<TradeKey>('masonry');
  const [selectedShift, setSelectedShift] = useState<ShiftOptionValue>('1');
  const [rateEditorRoleKey, setRateEditorRoleKey] = useState<string | null>(null);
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
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);

  const buildSnapshot = useCallback(
    (
      c: Record<string, string>,
      r: Record<string, string>,
      sc: LaborShiftDraft,
      ls: LumpSumEntriesMap
    ) => {
      try {
        return JSON.stringify(buildLaborPayload(c, r, sc, ls));
      } catch {
        return JSON.stringify({ c, r, sc, ls });
      }
    },
    []
  );

  const hydrateForm = useCallback(async () => {
    if (!selectedSiteId) return;
    if (labor) {
      const draft = readLaborShiftDraft(labor);
      const nextRates: Record<string, string> = {};
      WORKER_ROLES.forEach((role) => {
        nextRates[role.key] = String(
          (labor as Record<string, unknown>)[role.rateKey] ?? role.defaultRate
        );
      });
      const nextLumpSum = readLumpSumEntries(labor);
      setCounts(draft.counts);
      setShiftCounts(draft.extras);
      setRates(nextRates);
      setLumpSumEntries(nextLumpSum);
      setSelectedShift('1');
      setInitialSnapshot(buildSnapshot(draft.counts, nextRates, draft.extras, nextLumpSum));
    } else {
      const emptyDraft = readLaborShiftDraft(null);
      setCounts(emptyDraft.counts);
      setShiftCounts({});
      setLumpSumEntries({});
      setSelectedShift('1');
      let resolvedRates: Record<string, string> = {};
      WORKER_ROLES.forEach((role) => {
        resolvedRates[role.key] = String(role.defaultRate);
      });
      try {
        const recent = await getRecentRates();
        const nextRates: Record<string, string> = {};
        WORKER_ROLES.forEach((role) => {
          nextRates[role.key] = String(
            (recent as Record<string, unknown> | null)?.[role.rateKey] ?? role.defaultRate
          );
        });
        resolvedRates = nextRates;
        setRates(nextRates);
      } catch {
        // Keep default rates
      }
      setInitialSnapshot(buildSnapshot(emptyDraft.counts, resolvedRates, {}, {}));
    }
  }, [labor, selectedSiteId, getRecentRates, buildSnapshot]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void hydrateForm();
  }, [hydrateForm]);

  const changeDate = (days: number) => {
    const nextDate = stepSiteDate(selectedDate, days, getTodayLocalDateStr());
    if (nextDate !== selectedDate) {
      setSelectedDate(nextDate);
    }
  };

  const updateRoleShiftCount = (
    roleKey: string,
    shiftKey: '1' | '2' | '0.5' | '1.5',
    nextVal: number
  ) => {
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

  const getRoleShiftCount = (
    roleKey: string,
    shiftKey: '1' | '2' | '0.5' | '1.5'
  ): number => {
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

  const previewRecord = useMemo(() => {
    try {
      return buildLaborPayload(counts, rates, shiftCounts, lumpSumEntries);
    } catch {
      return null;
    }
  }, [counts, rates, shiftCounts, lumpSumEntries]);

  const totalAllWorkers = useMemo(() => calculateRecordLaborCount(previewRecord), [previewRecord]);
  const totalAllCost = useMemo(() => calculateRecordLaborCost(previewRecord), [previewRecord]);

  const hasChanges = useMemo(() => {
    if (!selectedSiteId || initialSnapshot === null) return false;
    return buildSnapshot(counts, rates, shiftCounts, lumpSumEntries) !== initialSnapshot;
  }, [selectedSiteId, initialSnapshot, buildSnapshot, counts, rates, shiftCounts, lumpSumEntries]);

  const currentTradeConfig = LABOR_TRADES.find((t) => t.key === activeTrade)!;
  const currentTradeRoles = WORKER_ROLES.filter((r) =>
    currentTradeConfig.roleKeys.includes(r.key)
  );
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
      setInitialSnapshot(JSON.stringify(payload));
      toast.success(
        'Attendance Saved',
        `${formatDateHuman(selectedDate)} • ${totalAllWorkers} workers`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save attendance.';
      Alert.alert('Save Failed', msg);
    } finally {
      setSaving(false);
    }
  };

  return {
    selectedSiteId,
    setUserSiteId,
    selectedDate,
    setSelectedDate,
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
