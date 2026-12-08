import { useState, useEffect, useMemo } from 'react';
import dayjs from 'dayjs';
import {
  WORKER_ROLES,
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  saveSiteWageRates,
} from '@/services/siteLabor';
import {
  LaborShiftDraft,
  readLaborShiftDraft,
  createLaborDraft,
  buildLaborPayload,
  LABOR_TRADES,
  TradeKey,
} from '@/lib/laborShifts';
import { ShiftOptionValue } from '@/components/labor/LabourShiftSelector';
import { SiteLaborDailyRow } from '@/types/database';
import { toast } from '@/lib/toast';
import { appDialog } from '@/lib/appDialog';

interface UseSiteLabourStateParams {
  siteId: string | undefined;
  siteName: string | undefined;
  labor: SiteLaborDailyRow | null | undefined;
  selectedDate: string;
  getRecentRates: () => Promise<any>;
  addLabor: (payload: any) => Promise<any>;
  editLabor: (laborId: string, payload: any) => Promise<any>;
  refetchLabor: () => Promise<any>;
  refetchBudget: () => Promise<any>;
}

export function useSiteLabourState({
  siteId,
  siteName,
  labor,
  selectedDate,
  getRecentRates,
  addLabor,
  editLabor,
  refetchLabor,
  refetchBudget,
}: UseSiteLabourStateParams) {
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
  const [modalTrade, setModalTrade] = useState<TradeKey>('masonry');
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
  const [attendanceError, setAttendanceError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (siteId) {
      getRecentRates().then((res) => {
        if (!cancelled) {
          setCachedRecentRates(res ?? null);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [siteId, getRecentRates]);

  useEffect(() => {
    if (showLabourModal || isEditingAttendance) return;
    const nextCounts: Record<string, string> = {};
    const nextRates: Record<string, string> = {};

    WORKER_ROLES.forEach((role) => {
      if (labor) {
        nextCounts[role.key] = readLaborShiftDraft(labor).counts[role.key];
        nextRates[role.key] = String(
          (labor as any)[role.rateKey] ??
            (cachedRecentRates as any)?.[role.rateKey] ??
            role.defaultRate
        );
      } else {
        nextCounts[role.key] = '0';
        nextRates[role.key] = String(
          (cachedRecentRates as any)?.[role.rateKey] ?? role.defaultRate
        );
      }
    });

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWorkerCounts(nextCounts);
    setWorkerShiftCounts(readLaborShiftDraft(labor).extras);
    setWorkerRates(nextRates);
  }, [labor, cachedRecentRates, selectedDate, showLabourModal, isEditingAttendance]);

  const handleOpenLabourModal = (targetRoleKey?: string) => {
    const nextCounts: Record<string, string> = {};
    const nextRates: Record<string, string> = {};

    WORKER_ROLES.forEach((role) => {
      if (labor) {
        nextCounts[role.key] = readLaborShiftDraft(labor).counts[role.key];
        nextRates[role.key] = String(
          (labor as any)[role.rateKey] ??
            (cachedRecentRates as any)?.[role.rateKey] ??
            role.defaultRate
        );
      } else {
        nextCounts[role.key] = '0';
        nextRates[role.key] = String(
          (cachedRecentRates as any)?.[role.rateKey] ?? role.defaultRate
        );
      }
    });

    const initialExtras = readLaborShiftDraft(labor).extras;
    setWorkerCounts(nextCounts);
    setWorkerShiftCounts(initialExtras);
    setWorkerRates(nextRates);
    setInitialLabourSnapshot(
      JSON.stringify({ counts: nextCounts, rates: nextRates, extras: initialExtras })
    );
    setRateEditorRoleKey(null);
    if (targetRoleKey) {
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
      }) !== initialLabourSnapshot
    );
  }, [showLabourModal, initialLabourSnapshot, workerCounts, workerRates, workerShiftCounts]);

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
    if (!roleToDelete || !labor || isDeletingRole) return;
    setIsDeletingRole(true);
    try {
      const draft = readLaborShiftDraft(labor);
      const nextCounts = { ...draft.counts, [roleToDelete.key]: '0' };
      const nextExtras = { ...draft.extras };
      delete nextExtras[roleToDelete.key];
      const payload = buildLaborPayload(nextCounts, workerRates, nextExtras);
      await editLabor(labor.id, payload);
      toast.success('Worker Removed', `Removed ${roleToDelete.label} from today's attendance`);
      setRoleToDelete(null);
      await Promise.all([refetchLabor(), refetchBudget()]);
    } catch (err: any) {
      toast.error('Failed to remove worker', err?.message || 'Failed to remove worker');
    } finally {
      setIsDeletingRole(false);
    }
  };

  const handleSaveAttendance = async () => {
    if (!siteId || isSavingAttendance) return;
    setIsSavingAttendance(true);
    try {
      const payload = buildLaborPayload(workerCounts, workerRates, workerShiftCounts);

      if (labor) {
        await editLabor(labor.id, payload);
      } else {
        await addLabor(payload);
      }

      setCachedRecentRates((prev: any) => ({
        ...prev,
        ...payload,
      }));

      setIsEditingAttendance(false);
      setShowLabourModal(false);
      const totalSavedWorkers = calculateRecordLaborCount(payload);
      toast.success(
        'Labor Attendance Saved',
        `${totalSavedWorkers} worker${totalSavedWorkers === 1 ? '' : 's'} recorded for ${dayjs(selectedDate).format('DD MMM')}`
      );
      await Promise.all([refetchLabor(), refetchBudget()]);
    } catch (err: any) {
      const message = String(err?.message || 'Failed to save daily labor');
      setAttendanceError(
        message.includes('Update the attendance database')
          ? 'Half-day and extra-shift attendance is not enabled yet. Please update the attendance setup and try again.'
          : message
      );
    } finally {
      setIsSavingAttendance(false);
    }
  };

  const handleOpenRatesModal = () => {
    const nextRates: Record<string, string> = {};
    WORKER_ROLES.forEach((role) => {
      const r =
        (cachedRecentRates as any)?.[role.rateKey] ??
        (labor as any)?.[role.rateKey] ??
        role.defaultRate;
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
    return WORKER_ROLES.every((role) => {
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
    if (!siteId || !siteName || isSavingRates) return;
    setIsSavingRates(true);
    try {
      const payload: Record<string, number> = {};
      WORKER_ROLES.forEach((role) => {
        const r = Number(workerRates[role.key] || '0');
        if (!Number.isFinite(r) || r < 0) throw new Error(`${role.label}: enter a valid rate per shift.`);
        payload[role.rateKey] = r;
      });

      await saveSiteWageRates(siteId, payload);

      if (labor) {
        await editLabor(labor.id, payload);
      } else {
        const insertPayload: any = { ...payload };
        WORKER_ROLES.forEach((role) => {
          insertPayload[role.countKey] = 0;
        });
        await addLabor(insertPayload);
      }

      setCachedRecentRates((prev: any) => ({
        ...prev,
        ...payload,
      }));

      setShowRatesModal(false);
      toast.success('Site Rates Updated', `Labour wage rates updated for ${siteName}`);
      await Promise.all([refetchLabor(), refetchBudget()]);
    } catch (err: any) {
      appDialog.error('Error', err?.message || 'Failed to update rates');
    } finally {
      setIsSavingRates(false);
    }
  };

  const handleChangeWorkerCount = (roleKey: string, nextCount: number) => {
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

  const attendanceDraft = useMemo(
    () => createLaborDraft(workerCounts, workerRates, workerShiftCounts),
    [workerCounts, workerRates, workerShiftCounts]
  );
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
    attendanceError,
    setAttendanceError,
    modalTotalWorkers,
    modalTotalWages,
    handleOpenLabourModal,
    handleCloseLabourModal,
    handleConfirmDeleteRole,
    handleSaveAttendance,
    handleOpenRatesModal,
    handleCloseRatesModal,
    handleSaveRates,
    handleChangeWorkerCount,
  };
}
