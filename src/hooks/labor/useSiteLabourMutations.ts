import { useRef, useState } from 'react';
import dayjs from 'dayjs';
import { calculateRecordLaborCount } from '@/services/siteLabor';
import {
  CustomWorkPreset,
  LaborShiftDraft,
  buildCustomWorkEntriesFromDraft,
  buildLaborPayload,
  readCustomWorkEntries,
  readLaborShiftDraft,
  readLumpSumEntries,
} from '@/lib/laborShifts';
import { networkStatus } from '@/services/networkStatus';
import { offlineQueue } from '@/services/offlineQueue';
import { toast, createMutationAttemptId } from '@/lib/toast';
import { SiteLaborDailyRow } from '@/types/database';

interface UseSiteLabourMutationsParams {
  siteId: string | undefined;
  labor: SiteLaborDailyRow | null | undefined;
  selectedDate: string;
  workerCounts: Record<string, string>;
  workerRates: Record<string, string>;
  workerShiftCounts: LaborShiftDraft;
  customWorkPresets: CustomWorkPreset[];
  customWorkCounts: Record<string, string>;
  customWorkRates: Record<string, string>;
  customWorkShiftCounts: LaborShiftDraft;
  hasLabourChanges?: boolean;
  isLabourRatesValid?: boolean;
  persistCustomWorkRates: (siteId: string, userId: string | null | undefined) => Promise<void>;
  setCachedRecentRates: (updater: (prev: any) => any) => void;
  setIsEditingAttendance: (editing: boolean) => void;
  setShowLabourModal: (open: boolean) => void;
  addLabor: (payload: any) => Promise<any>;
  editLabor: (laborId: string, payload: any) => Promise<any>;
  deleteLabor?: (laborId: string, workDate: string) => Promise<any>;
  refetchLabor: () => Promise<any>;
  refetchBudget: () => Promise<any>;
  mountedRef: { current: boolean };
  activeUserIdRef: { current: string | null | undefined };
}

export function useSiteLabourMutations({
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
  hasLabourChanges = true,
  isLabourRatesValid = true,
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
}: UseSiteLabourMutationsParams) {
  const deletingRoleRef = useRef(false);
  const deletingLaborRef = useRef(false);
  const savingAttendanceRef = useRef(false);

  const [isSavingAttendance, setIsSavingAttendance] = useState(false);
  const [roleToDelete, setRoleToDelete] = useState<{ key: string; label: string } | null>(null);
  const [isDeletingRole, setIsDeletingRole] = useState(false);
  const [laborToDelete, setLaborToDelete] = useState<SiteLaborDailyRow | null>(null);
  const [isDeletingLabor, setIsDeletingLabor] = useState(false);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);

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
        readCustomWorkEntries(labor),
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
        attemptId,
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
    if (!hasLabourChanges || !isLabourRatesValid) return;
    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId('labor-save');
    savingAttendanceRef.current = true;
    setIsSavingAttendance(true);
    try {
      const customEntries = buildCustomWorkEntriesFromDraft(
        customWorkPresets,
        customWorkCounts,
        customWorkRates,
        customWorkShiftCounts,
      );
      const payload = buildLaborPayload(
        workerCounts,
        workerRates,
        workerShiftCounts,
        readLumpSumEntries(labor),
        customEntries,
      );

      if (labor) {
        await editLabor(labor.id, payload);
      } else {
        await addLabor(payload);
      }

      await persistCustomWorkRates(siteId, startUserId);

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
        attemptId,
      );
      await Promise.all([refetchLabor(), refetchBudget()]);
    } catch (err: any) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      const message = String(err?.message || 'Failed to save daily labor');
      setAttendanceError(
        message.includes('Update the attendance database')
          ? 'Half-day and extra-shift attendance is not enabled yet. Please update the attendance setup and try again.'
          : message,
      );
    } finally {
      savingAttendanceRef.current = false;
      if (mountedRef.current) setIsSavingAttendance(false);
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
        attemptId,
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

  return {
    isSavingAttendance,
    roleToDelete,
    setRoleToDelete,
    isDeletingRole,
    laborToDelete,
    setLaborToDelete,
    isDeletingLabor,
    attendanceError,
    setAttendanceError,
    handleConfirmDeleteRole,
    handleSaveAttendance,
    handleConfirmDeleteLabor,
  };
}
