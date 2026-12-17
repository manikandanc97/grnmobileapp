import { useState, useEffect, useMemo, useRef } from 'react';
import dayjs from 'dayjs';
import {
  WORKER_ROLES,
  DEFAULT_WORKER_ROLES,
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  getRecordRoleCount,
  getRecordRoleRateOrDefault,
  saveSiteWageRates,
  getSiteCustomWorks,
  saveSiteCustomWorks,
} from '@/services/siteLabor';
import { networkStatus } from '@/services/networkStatus';
import { offlineQueue } from '@/services/offlineQueue';
import { useAuth } from '@/providers/AuthProvider';
import {
  LaborShiftDraft,
  readLaborShiftDraft,
  readLumpSumEntries,
  readExtraRoleEntries,
  createLaborDraft,
  buildLaborPayload,
  LABOR_TRADES,
  TradeKey,
  CustomWorkPreset,
  CustomWorkEntry,
  readCustomWorkEntries,
  readCustomWorkShiftDraft,
  mergeCustomWorkPresets,
  normalizeCustomWorkName,
  makeCustomWorkKey,
  buildCustomWorkEntriesFromDraft,
} from '@/lib/laborShifts';
import { ShiftOptionValue } from '@/components/labor/LabourShiftSelector';
import { SiteLaborDailyRow } from '@/types/database';
import { toast, createMutationAttemptId } from '@/lib/toast';
import { appDialog } from '@/lib/appDialog';

interface UseSiteLabourStateParams {
  siteId: string | undefined;
  siteName: string | undefined;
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
  const deletingRoleRef = useRef(false);
  const deletingLaborRef = useRef(false);
  const savingAttendanceRef = useRef(false);
  const savingRatesRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [isEditingAttendance, setIsEditingAttendance] = useState(false);
  const [isSavingAttendance, setIsSavingAttendance] = useState(false);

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
  const [customWorkPresets, setCustomWorkPresets] = useState<CustomWorkPreset[]>([]);
  const [customWorkCounts, setCustomWorkCounts] = useState<Record<string, string>>({});
  const [customWorkRates, setCustomWorkRates] = useState<Record<string, string>>({});
  const [customWorkShiftCounts, setCustomWorkShiftCounts] = useState<LaborShiftDraft>({});
  const [modalTrade, setModalTrade] = useState<TradeKey | 'custom'>('masonry');
  const [modalShift, setModalShift] = useState<ShiftOptionValue>('1');
  const [rateEditorRoleKey, setRateEditorRoleKey] = useState<string | null>(null);

  const [showRatesModal, setShowRatesModal] = useState(false);
  const [isSavingRates, setIsSavingRates] = useState(false);
  const [initialRatesSnapshot, setInitialRatesSnapshot] = useState<string | null>(null);
  const [cachedRecentRates, setCachedRecentRates] = useState<any | null>(null);

  const [showLabourModal, setShowLabourModal] = useState(false);
  const [initialLabourSnapshot, setInitialLabourSnapshot] = useState<string | null>(null);
  const [roleToDelete, setRoleToDelete] = useState<{ key: string; label: string } | null>(null);
  const [isDeletingRole, setIsDeletingRole] = useState(false);
  const [laborToDelete, setLaborToDelete] = useState<SiteLaborDailyRow | null>(null);
  const [isDeletingLabor, setIsDeletingLabor] = useState(false);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (siteId) {
      Promise.all([getRecentRates(), getSiteCustomWorks(siteId, userId)]).then(([res, savedWorks]) => {
        if (!cancelled) {
          setCachedRecentRates(res ?? null);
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
          setCustomWorkPresets(mergeCustomWorkPresets(savedWorks, historyPresets));
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [siteId, userId, getRecentRates, history, labor]);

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
    const customDraft = readCustomWorkShiftDraft(labor);
    const mergedPresets = mergeCustomWorkPresets(
      customWorkPresets,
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
    setWorkerCounts(nextCounts);
    setWorkerShiftCounts(initialExtras);
    setWorkerRates(nextRates);
    setInitialLabourSnapshot(
      JSON.stringify({
        counts: nextCounts,
        rates: nextRates,
        extras: initialExtras,
        customCounts: nextCustomCounts,
        customRates: nextCustomRates,
        customExtras: nextCustomExtras,
      })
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

  const hasLabourChanges = useMemo(() => {
    if (!showLabourModal || initialLabourSnapshot === null) return false;
    return (
      JSON.stringify({
        counts: workerCounts,
        rates: workerRates,
        extras: workerShiftCounts,
        customCounts: customWorkCounts,
        customRates: customWorkRates,
        customExtras: customWorkShiftCounts,
      }) !== initialLabourSnapshot
    );
  }, [
    showLabourModal,
    initialLabourSnapshot,
    workerCounts,
    workerRates,
    workerShiftCounts,
    customWorkCounts,
    customWorkRates,
    customWorkShiftCounts,
  ]);

  const handleCloseLabourModal = () => {
    if (isSavingAttendance) return;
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
      'warning'
    );
  };

  const handleConfirmDeleteRole = async () => {
    if (!roleToDelete || !labor || deletingRoleRef.current || isDeletingRole) return;
    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId('labor-role-delete');
    deletingRoleRef.current = true;
    setIsDeletingRole(true);
    const removedRole = roleToDelete;
    try {
      const draft = readLaborShiftDraft(labor);
      const nextCounts = { ...draft.counts, [removedRole.key]: '0' };
      const nextExtras = { ...draft.extras };
      delete nextExtras[removedRole.key];
      const payload = buildLaborPayload(
        nextCounts,
        workerRates,
        nextExtras,
        readLumpSumEntries(labor),
        readCustomWorkEntries(labor)
      );
      await editLabor(labor.id, payload);
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      const isOfflineSave =
        offlineQueue.consumeEnqueuedOffline(labor.id) ||
        offlineQueue.consumeEnqueuedOffline(`${siteId}_${selectedDate}`) ||
        !networkStatus.getNetworkState().isConnected;
      toast.success(
        isOfflineSave ? 'Saved locally' : 'Worker Removed',
        isOfflineSave
          ? 'Attendance update will sync when online.'
          : `Removed ${removedRole.label} from today's attendance`,
        undefined,
        attemptId
      );
      setRoleToDelete(null);
      await Promise.all([refetchLabor(), refetchBudget()]);
    } catch (err: any) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      toast.error('Failed to remove worker', err?.message || 'Failed to remove worker', undefined, attemptId);
    } finally {
      deletingRoleRef.current = false;
      if (mountedRef.current) setIsDeletingRole(false);
    }
  };

  const handleSaveAttendance = async () => {
    if (!siteId || savingAttendanceRef.current || isSavingAttendance) return;
    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId('labor-save');
    savingAttendanceRef.current = true;
    setIsSavingAttendance(true);
    try {
      const customEntries = buildCustomWorkEntriesFromDraft(
        customWorkPresets,
        customWorkCounts,
        customWorkRates,
        customWorkShiftCounts
      );
      const payload = buildLaborPayload(
        workerCounts,
        workerRates,
        workerShiftCounts,
        readLumpSumEntries(labor),
        customEntries
      );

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
        await saveSiteCustomWorks(siteId, updatedPresets, startUserId);
      }

      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      setCachedRecentRates((prev: any) => ({
        ...prev,
        ...payload,
      }));

      setIsEditingAttendance(false);
      setShowLabourModal(false);
      const totalSavedWorkers = calculateRecordLaborCount(payload);
      const isOfflineSave =
        (labor && offlineQueue.consumeEnqueuedOffline(labor.id)) ||
        offlineQueue.consumeEnqueuedOffline(`${siteId}_${selectedDate}`) ||
        !networkStatus.getNetworkState().isConnected;
      toast.success(
        isOfflineSave ? 'Saved locally' : 'Labor Attendance Saved',
        isOfflineSave
          ? 'Attendance will sync when online.'
          : `${totalSavedWorkers} worker${totalSavedWorkers === 1 ? '' : 's'} recorded for ${dayjs(selectedDate).format('DD MMM')}`,
        undefined,
        attemptId
      );
      await Promise.all([refetchLabor(), refetchBudget()]);
    } catch (err: any) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      const message = String(err?.message || 'Failed to save daily labor');
      setAttendanceError(
        message.includes('Update the attendance database')
          ? 'Half-day and extra-shift attendance is not enabled yet. Please update the attendance setup and try again.'
          : message
      );
    } finally {
      savingAttendanceRef.current = false;
      if (mountedRef.current) setIsSavingAttendance(false);
    }
  };

  const handleOpenRatesModal = () => {
    const nextRates: Record<string, string> = {};
    DEFAULT_WORKER_ROLES.forEach((role) => {
      const r = getRecordRoleRateOrDefault(cachedRecentRates, role.key, labor as any);
      nextRates[role.key] = String(r);
    });
    setWorkerRates(nextRates);
    setInitialRatesSnapshot(JSON.stringify(nextRates));
    setShowRatesModal(true);
  };

  const hasRatesChanges = useMemo(() => {
    if (!showRatesModal || initialRatesSnapshot === null) return false;
    return JSON.stringify(workerRates) !== initialRatesSnapshot;
  }, [showRatesModal, initialRatesSnapshot, workerRates]);

  const isRatesValid = useMemo(() => {
    return DEFAULT_WORKER_ROLES.every((role) => {
      const raw = (workerRates[role.key] ?? '').trim();
      if (!raw) return false;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0;
    });
  }, [workerRates]);

  const handleCloseRatesModal = () => {
    if (isSavingRates) return;
    if (!hasRatesChanges) {
      setShowRatesModal(false);
      return;
    }
    appDialog.alert(
      'Discard Changes?',
      'You have unsaved wage rate changes. Are you sure you want to leave?',
      [
        { text: 'Keep Editing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => setShowRatesModal(false),
        },
      ],
      'warning'
    );
  };

  const handleSaveRates = async () => {
    if (!siteId || !siteName || savingRatesRef.current || isSavingRates) return;
    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId('site-rates-save');
    savingRatesRef.current = true;
    setIsSavingRates(true);
    try {
      const siteWagePayload: Record<string, number> = {};
      const dbColumnPayload: Record<string, any> = {};
      const existingExtraRoles = readExtraRoleEntries(labor);
      const nextExtraRoles = { ...existingExtraRoles };
      let hasJsonRoleUpdate = false;

      DEFAULT_WORKER_ROLES.forEach((role) => {
        const r = Number(workerRates[role.key] || '0');
        if (!Number.isFinite(r) || r < 0) throw new Error(`${role.label}: enter a valid rate per shift.`);
        siteWagePayload[role.rateKey] = r;
        if (role.storage === 'json') {
          hasJsonRoleUpdate = true;
          nextExtraRoles[role.key] = {
            count: existingExtraRoles[role.key]?.count ?? getRecordRoleCount(labor, role.key),
            rate: r,
            ...(existingExtraRoles[role.key]?.shifts ? { shifts: existingExtraRoles[role.key].shifts } : {}),
          };
        } else {
          dbColumnPayload[role.rateKey] = r;
        }
      });

      if (hasJsonRoleUpdate) {
        const existingLumpSum =
          labor?.lump_sum_entries && typeof labor.lump_sum_entries === 'object' && !Array.isArray(labor.lump_sum_entries)
            ? { ...(labor.lump_sum_entries as Record<string, unknown>) }
            : {};
        existingLumpSum._extra_roles = nextExtraRoles;
        dbColumnPayload.lump_sum_entries = existingLumpSum;
      }

      await saveSiteWageRates(siteId, siteWagePayload);

      if (labor) {
        await editLabor(labor.id, dbColumnPayload);
      } else {
        const insertPayload: any = { ...dbColumnPayload };
        WORKER_ROLES.forEach((role) => {
          if (role.storage === 'column') {
            insertPayload[role.countKey] = 0;
          }
        });
        await addLabor(insertPayload);
      }

      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      setCachedRecentRates((prev: any) => ({
        ...prev,
        ...siteWagePayload,
        ...(dbColumnPayload.lump_sum_entries ? { lump_sum_entries: dbColumnPayload.lump_sum_entries } : {}),
      }));

      setShowRatesModal(false);
      const isOfflineSave =
        (labor && offlineQueue.consumeEnqueuedOffline(labor.id)) ||
        offlineQueue.consumeEnqueuedOffline(`${siteId}_${selectedDate}`) ||
        !networkStatus.getNetworkState().isConnected;
      toast.success(
        isOfflineSave ? 'Saved locally' : 'Site Rates Updated',
        isOfflineSave ? 'Wage rates will sync when online.' : `Labour wage rates updated for ${siteName}`,
        undefined,
        attemptId
      );
      await Promise.all([refetchLabor(), refetchBudget()]);
    } catch (err: any) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      appDialog.error('Error', err?.message || 'Failed to update rates');
    } finally {
      savingRatesRef.current = false;
      if (mountedRef.current) setIsSavingRates(false);
    }
  };

  const handleConfirmDeleteLabor = async () => {
    if (!laborToDelete || !deleteLabor || !siteId || deletingLaborRef.current || isDeletingLabor) return;
    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId('labor-record-delete');
    deletingLaborRef.current = true;
    setIsDeletingLabor(true);
    const target = laborToDelete;
    try {
      await deleteLabor(target.id, target.work_date);
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      const isOfflineSave =
        offlineQueue.consumeEnqueuedOffline(target.id) ||
        !networkStatus.getNetworkState().isConnected;
      toast.success(
        isOfflineSave ? 'Saved locally' : 'Attendance Deleted',
        isOfflineSave
          ? 'Deletion will sync when online.'
          : `Removed attendance for ${dayjs(target.work_date).format('DD MMM YYYY')}`,
        undefined,
        attemptId
      );
      setLaborToDelete(null);
      await Promise.all([refetchLabor(), refetchBudget()]);
    } catch (err: any) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      toast.error('Failed to delete attendance', err?.message || 'Failed to delete attendance', undefined, attemptId);
    } finally {
      deletingLaborRef.current = false;
      if (mountedRef.current) setIsDeletingLabor(false);
    }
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
      (r) => r.label.toLowerCase() === normalized.toLowerCase()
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
      if (modalShift === '1') {
        setCustomWorkCounts((prev) => ({ ...prev, [roleKey]: String(nextCount) }));
      } else {
        setCustomWorkShiftCounts((prev) => ({
          ...prev,
          [roleKey]: {
            ...(prev[roleKey] || {}),
            [modalShift]: String(nextCount),
          },
        }));
      }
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
      setCustomWorkRates((prev) => ({ ...prev, [roleKey]: val }));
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
        customWorkShiftCounts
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
    isSavingAttendance,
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
    showRatesModal,
    setShowRatesModal,
    isSavingRates,
    hasRatesChanges,
    isRatesValid,
    hasLabourChanges,
    cachedRecentRates,
    showLabourModal,
    roleToDelete,
    setRoleToDelete,
    isDeletingRole,
    laborToDelete,
    setLaborToDelete,
    isDeletingLabor,
    attendanceError,
    setAttendanceError,
    modalTotalWorkers,
    modalTotalWages,
    handleOpenLabourModal,
    handleCloseLabourModal,
    handleConfirmDeleteRole,
    handleConfirmDeleteLabor,
    handleSaveAttendance,
    handleOpenRatesModal,
    handleCloseRatesModal,
    handleSaveRates,
    handleAddCustomWork,
    handleChangeWorkerCount,
    handleChangeAnyWorkerRate,
  };
}
