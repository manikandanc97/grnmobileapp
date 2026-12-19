import { useState, useEffect, useMemo, useRef } from 'react';
import {
  WORKER_ROLES,
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  getRecordRoleRateOrDefault,
  getSiteCustomWorks,
  saveSiteCustomWorks,
} from '@/services/siteLabor';
import { useAuth } from '@/providers/AuthProvider';
import {
  LaborShiftDraft,
  readLaborShiftDraft,
  readLumpSumEntries,
  createLaborDraft,
  LABOR_TRADES,
  TradeKey,
  CustomWorkPreset,
  CustomWorkEntry,
  readCustomWorkEntries,
  mergeCustomWorkPresets,
  normalizeCustomWorkName,
  makeCustomWorkKey,
  buildCustomWorkEntriesFromDraft,
} from '@/lib/laborShifts';
import { ShiftOptionValue } from '@/components/labor/LabourShiftSelector';
import { SiteLaborDailyRow } from '@/types/database';
import { appDialog } from '@/lib/appDialog';
import {
  buildCustomWorkDraftFromRecord,
  useCustomWorkState,
} from '@/hooks/labor/useCustomWorkState';
import {
  buildAttendanceSnapshot,
  isAttendanceRatesValid,
} from '@/hooks/labor/attendanceFormValidation';
import { useSiteWageRatesModal } from '@/hooks/labor/useSiteWageRatesModal';
import { useSiteLabourMutations } from '@/hooks/labor/useSiteLabourMutations';

interface UseSiteLabourStateParams {
  siteId: string | undefined;
  siteName: string | undefined;
  enabled?: boolean;
  labor: SiteLaborDailyRow | null | undefined;
  history?: SiteLaborDailyRow[];
  selectedDate: string;
  getRecentRates: () => Promise<any>;
  addLabor: (payload: any) => Promise<any>;
  editLabor: (laborId: string, payload: any) => Promise<any>;
  deleteLabor?: (laborId: string, workDate: string) => Promise<any>;
  refetchLabor: () => Promise<any>;
  refetchBudget: () => Promise<any>;
}

export function useSiteLabourState({
  siteId,
  siteName,
  enabled = true,
  labor,
  history = [],
  selectedDate,
  getRecentRates,
  addLabor,
  editLabor,
  deleteLabor,
  refetchLabor,
  refetchBudget,
}: UseSiteLabourStateParams) {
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

  const [isEditingAttendance, setIsEditingAttendance] = useState(false);

  const [workerCounts, setWorkerCounts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    WORKER_ROLES.forEach((r) => {
      init[r.key] = '0';
    });
    return init;
  });

  const [workerRates, setWorkerRates] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    WORKER_ROLES.forEach((r) => {
      init[r.key] = String(r.defaultRate);
    });
    return init;
  });

  const [workerShiftCounts, setWorkerShiftCounts] = useState<LaborShiftDraft>({});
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
    updateCustomWorkRate,
    persistCustomWorkRates,
  } = useCustomWorkState();

  const [modalTrade, setModalTrade] = useState<TradeKey | 'custom'>('masonry');
  const [modalShift, setModalShift] = useState<ShiftOptionValue>('1');
  const [rateEditorRoleKey, setRateEditorRoleKey] = useState<string | null>(null);
  const [cachedRecentRates, setCachedRecentRates] = useState<any | null>(null);
  const [showLabourModal, setShowLabourModal] = useState(false);
  const [initialLabourSnapshot, setInitialLabourSnapshot] = useState<string | null>(null);

  const [savedCustomWorks, setSavedCustomWorks] = useState<CustomWorkPreset[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (enabled && siteId) {
      Promise.all([getRecentRates(), getSiteCustomWorks(siteId, userId)]).then(([res, savedWorks]) => {
        if (!cancelled) {
          setCachedRecentRates(res ?? null);
          setSavedCustomWorks(savedWorks);
        }
      });
    } else if (!siteId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCachedRecentRates(null);
      setSavedCustomWorks([]);
    }
    return () => {
      cancelled = true;
    };
  }, [enabled, siteId, userId, getRecentRates]);

  useEffect(() => {
    if (!enabled || !siteId) return;
    const historyPresets: CustomWorkPreset[] = [];
    for (const row of history) {
      for (const cw of readCustomWorkEntries(row)) {
        historyPresets.push({ key: cw.key, name: cw.name, defaultRate: cw.rate });
      }
    }
    if (labor) {
      for (const cw of readCustomWorkEntries(labor)) {
        historyPresets.push({ key: cw.key, name: cw.name, defaultRate: cw.rate });
      }
    }
    setCustomWorkPresets(mergeCustomWorkPresets(savedCustomWorks, historyPresets));
  }, [enabled, siteId, savedCustomWorks, history, labor, setCustomWorkPresets]);

  useEffect(() => {
    if (showLabourModal || isEditingAttendance) return;
    const nextCounts: Record<string, string> = {};
    const nextRates: Record<string, string> = {};

    const draft = readLaborShiftDraft(labor);
    WORKER_ROLES.forEach((role) => {
      if (labor) {
        nextCounts[role.key] = draft.counts[role.key];
        nextRates[role.key] = String(getRecordRoleRateOrDefault(labor, role.key, cachedRecentRates));
      } else {
        nextCounts[role.key] = '0';
        nextRates[role.key] = String(getRecordRoleRateOrDefault(null, role.key, cachedRecentRates));
      }
    });

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWorkerCounts(nextCounts);
    setWorkerShiftCounts(draft.extras);
    setWorkerRates(nextRates);
  }, [labor, cachedRecentRates, selectedDate, showLabourModal, isEditingAttendance]);

  const hasLabourChanges = useMemo(() => {
    if (!showLabourModal || initialLabourSnapshot === null) return false;
    return (
      buildAttendanceSnapshot(
        workerCounts,
        workerRates,
        workerShiftCounts,
        readLumpSumEntries(labor),
        customWorkPresets,
        customWorkCounts,
        customWorkRates,
        customWorkShiftCounts,
      ) !== initialLabourSnapshot
    );
  }, [
    showLabourModal,
    initialLabourSnapshot,
    workerCounts,
    workerRates,
    workerShiftCounts,
    labor,
    customWorkPresets,
    customWorkCounts,
    customWorkRates,
    customWorkShiftCounts,
  ]);

  const isLabourRatesValid = useMemo(
    () => isAttendanceRatesValid(workerRates, customWorkRates),
    [workerRates, customWorkRates],
  );

  const mutations = useSiteLabourMutations({
    siteId,
    labor,
    selectedDate,
    workerCounts,
    workerRates,
    workerShiftCounts,
    customWorkPresets,
    customWorkCounts,
    customWorkRates,
    customWorkShiftCounts,
    hasLabourChanges,
    isLabourRatesValid,
    persistCustomWorkRates,
    setCachedRecentRates,
    setIsEditingAttendance,
    setShowLabourModal,
    addLabor,
    editLabor,
    deleteLabor,
    refetchLabor,
    refetchBudget,
    mountedRef,
    activeUserIdRef,
  });

  const ratesModal = useSiteWageRatesModal({
    siteId,
    siteName,
    labor,
    selectedDate,
    workerRates,
    setWorkerRates,
    cachedRecentRates,
    setCachedRecentRates,
    addLabor,
    editLabor,
    refetchLabor,
    refetchBudget,
    mountedRef,
    activeUserIdRef,
  });

  const handleOpenLabourModal = (targetRoleKey?: string) => {
    const nextCounts: Record<string, string> = {};
    const nextRates: Record<string, string> = {};
    const draft = readLaborShiftDraft(labor);

    WORKER_ROLES.forEach((role) => {
      if (labor) {
        nextCounts[role.key] = draft.counts[role.key];
        nextRates[role.key] = String(getRecordRoleRateOrDefault(labor, role.key, cachedRecentRates));
      } else {
        nextCounts[role.key] = '0';
        nextRates[role.key] = String(getRecordRoleRateOrDefault(null, role.key, cachedRecentRates));
      }
    });

    const initialExtras = draft.extras;
    const customDraft = buildCustomWorkDraftFromRecord(customWorkPresets, labor);
    applyCustomWorkDraft(customDraft);
    setWorkerCounts(nextCounts);
    setWorkerShiftCounts(initialExtras);
    setWorkerRates(nextRates);
    setInitialLabourSnapshot(
      buildAttendanceSnapshot(
        nextCounts,
        nextRates,
        initialExtras,
        readLumpSumEntries(labor),
        customWorkPresets,
        customDraft.counts,
        customDraft.rates,
        customDraft.extras,
      ),
    );
    setRateEditorRoleKey(null);
    if (targetRoleKey === 'custom') {
      setModalTrade('custom');
    } else if (targetRoleKey) {
      const matchedTrade = LABOR_TRADES.find((t) => t.roleKeys.includes(targetRoleKey));
      if (matchedTrade) setModalTrade(matchedTrade.key);
    } else {
      setModalTrade('masonry');
    }
    setModalShift('1');
    setShowLabourModal(true);
  };

  const handleCloseLabourModal = () => {
    if (mutations.isSavingAttendance) return;
    const close = () => {
      setRateEditorRoleKey(null);
      setShowLabourModal(false);
    };
    if (!hasLabourChanges) {
      close();
      return;
    }
    appDialog.alert(
      'Discard Changes?',
      'You have unsaved attendance changes. Are you sure you want to leave?',
      [
        { text: 'Keep Editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: close },
      ],
      'warning',
    );
  };

  const handleAddCustomWork = async (rawName: string, rawRate: string): Promise<{ ok: boolean; error?: string }> => {
    const normalized = normalizeCustomWorkName(rawName);
    if (!normalized || normalized.length < 2) {
      return { ok: false, error: 'Work name must be at least 2 characters.' };
    }
    if (normalized.length > 40) {
      return { ok: false, error: 'Work name must be 40 characters or less.' };
    }
    const builtInDup = WORKER_ROLES.some(
      (r) => r.label.toLowerCase() === normalized.toLowerCase(),
    );
    const key = makeCustomWorkKey(normalized);
    const customDup = customWorkPresets.some((p) => p.key === key);
    if (builtInDup || customDup) {
      return { ok: false, error: 'This work name already exists.' };
    }
    const parsedRate = Number((rawRate || '').trim() || '0');
    if (!Number.isFinite(parsedRate) || parsedRate < 0) {
      return { ok: false, error: 'Enter a valid daily wage.' };
    }

    const newPreset: CustomWorkPreset = { key, name: normalized, defaultRate: parsedRate };
    const nextPresets = mergeCustomWorkPresets(customWorkPresets, [newPreset]);
    setCustomWorkPresets(nextPresets);
    setCustomWorkCounts((prev) => ({ ...prev, [key]: '1' }));
    setCustomWorkRates((prev) => ({ ...prev, [key]: String(parsedRate) }));
    setCustomWorkShiftCounts((prev) => ({ ...prev, [key]: {} }));
    if (siteId) {
      await saveSiteCustomWorks(siteId, nextPresets, activeUserIdRef.current);
    }
    return { ok: true };
  };

  const handleChangeWorkerCount = (roleKey: string, nextCount: number) => {
    if (roleKey.startsWith('custom:')) {
      updateCustomWorkShiftCount(roleKey, modalShift, nextCount);
      return;
    }
    if (modalShift === '1') {
      setWorkerCounts((prev) => ({ ...prev, [roleKey]: String(nextCount) }));
    } else {
      setWorkerShiftCounts((prev) => ({
        ...prev,
        [roleKey]: {
          ...(prev[roleKey] || {}),
          [modalShift]: String(nextCount),
        },
      }));
    }
  };

  const handleChangeAnyWorkerRate = (roleKey: string, val: string) => {
    if (roleKey.startsWith('custom:')) {
      updateCustomWorkRate(roleKey, val);
      return;
    }
    setWorkerRates((prev) => ({ ...prev, [roleKey]: val }));
  };

  const attendanceDraft = useMemo(() => {
    let customEntries: CustomWorkEntry[] = [];
    try {
      customEntries = buildCustomWorkEntriesFromDraft(
        customWorkPresets,
        customWorkCounts,
        customWorkRates,
        customWorkShiftCounts,
      );
    } catch {
      customEntries = [];
    }
    return createLaborDraft(workerCounts, workerRates, workerShiftCounts, undefined, customEntries);
  }, [workerCounts, workerRates, workerShiftCounts, customWorkPresets, customWorkCounts, customWorkRates, customWorkShiftCounts]);
  const modalTotalWorkers = calculateRecordLaborCount(attendanceDraft);
  const modalTotalWages = calculateRecordLaborCost(attendanceDraft);

  return {
    isEditingAttendance,
    setIsEditingAttendance,
    isSavingAttendance: mutations.isSavingAttendance,
    workerCounts,
    workerRates,
    setWorkerRates,
    workerShiftCounts,
    customWorkPresets,
    customWorkCounts,
    customWorkRates,
    customWorkShiftCounts,
    modalTrade,
    setModalTrade,
    modalShift,
    setModalShift,
    rateEditorRoleKey,
    setRateEditorRoleKey,
    showRatesModal: ratesModal.showRatesModal,
    setShowRatesModal: ratesModal.setShowRatesModal,
    isSavingRates: ratesModal.isSavingRates,
    hasRatesChanges: ratesModal.hasRatesChanges,
    isRatesValid: ratesModal.isRatesValid,
    hasLabourChanges,
    isLabourRatesValid,
    cachedRecentRates,
    showLabourModal,
    roleToDelete: mutations.roleToDelete,
    setRoleToDelete: mutations.setRoleToDelete,
    isDeletingRole: mutations.isDeletingRole,
    laborToDelete: mutations.laborToDelete,
    setLaborToDelete: mutations.setLaborToDelete,
    isDeletingLabor: mutations.isDeletingLabor,
    attendanceError: mutations.attendanceError,
    setAttendanceError: mutations.setAttendanceError,
    modalTotalWorkers,
    modalTotalWages,
    handleOpenLabourModal,
    handleCloseLabourModal,
    handleConfirmDeleteRole: mutations.handleConfirmDeleteRole,
    handleConfirmDeleteLabor: mutations.handleConfirmDeleteLabor,
    handleSaveAttendance: mutations.handleSaveAttendance,
    handleOpenRatesModal: ratesModal.handleOpenRatesModal,
    handleCloseRatesModal: ratesModal.handleCloseRatesModal,
    handleSaveRates: ratesModal.handleSaveRates,
    handleAddCustomWork,
    handleChangeWorkerCount,
    handleChangeAnyWorkerRate,
  };
}
