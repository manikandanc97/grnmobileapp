import { useMemo, useRef, useState } from 'react';
import {
  DEFAULT_WORKER_ROLES,
  WORKER_ROLES,
  getRecordRoleCount,
  getRecordRoleRateOrDefault,
  saveSiteWageRates,
} from '@/services/siteLabor';
import { readExtraRoleEntries } from '@/lib/laborShifts';
import { networkStatus } from '@/services/networkStatus';
import { offlineQueue } from '@/services/offlineQueue';
import { toast, createMutationAttemptId } from '@/lib/toast';
import { appDialog } from '@/lib/appDialog';
import { normalizeNumericInput, normalizeStringRecord } from '@/lib/formDirtyState';
import { SiteLaborDailyRow } from '@/types/database';

interface UseSiteWageRatesModalParams {
  siteId: string | undefined;
  siteName: string | undefined;
  labor: SiteLaborDailyRow | null | undefined;
  selectedDate: string;
  workerRates: Record<string, string>;
  setWorkerRates: (rates: Record<string, string>) => void;
  cachedRecentRates: any | null;
  setCachedRecentRates: (updater: (prev: any) => any) => void;
  addLabor: (payload: any) => Promise<any>;
  editLabor: (laborId: string, payload: any) => Promise<any>;
  refetchLabor: () => Promise<any>;
  refetchBudget: () => Promise<any>;
  mountedRef: { current: boolean };
  activeUserIdRef: { current: string | null | undefined };
}

export function useSiteWageRatesModal({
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
}: UseSiteWageRatesModalParams) {
  const savingRatesRef = useRef(false);
  const [showRatesModal, setShowRatesModal] = useState(false);
  const [isSavingRates, setIsSavingRates] = useState(false);
  const [initialRatesSnapshot, setInitialRatesSnapshot] = useState<string | null>(null);

  const handleOpenRatesModal = () => {
    const nextRates: Record<string, string> = {};
    DEFAULT_WORKER_ROLES.forEach((role) => {
      const r = getRecordRoleRateOrDefault(cachedRecentRates, role.key, labor as any);
      nextRates[role.key] = String(r);
    });
    setWorkerRates(nextRates);
    setInitialRatesSnapshot(JSON.stringify(normalizeStringRecord(nextRates, normalizeNumericInput)));
    setShowRatesModal(true);
  };

  const hasRatesChanges = useMemo(() => {
    if (!showRatesModal || initialRatesSnapshot === null) return false;
    return JSON.stringify(normalizeStringRecord(workerRates, normalizeNumericInput)) !== initialRatesSnapshot;
  }, [showRatesModal, initialRatesSnapshot, workerRates]);

  const isRatesValid = useMemo(() => {
    return DEFAULT_WORKER_ROLES.every((role) => {
      const raw = (workerRates[role.key] ?? '').trim();
      if (!raw || !/^\d+(\.\d+)?$/.test(raw)) return false;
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
      'warning',
    );
  };

  const handleSaveRates = async () => {
    if (!siteId || !siteName || savingRatesRef.current || isSavingRates) return;
    if (!hasRatesChanges || !isRatesValid) return;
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
        if (!Number.isFinite(r) || r < 0) {
          throw new Error(`${role.label}: enter a valid rate per shift.`);
        }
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
          labor?.lump_sum_entries &&
          typeof labor.lump_sum_entries === 'object' &&
          !Array.isArray(labor.lump_sum_entries)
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
      setInitialRatesSnapshot(JSON.stringify(normalizeStringRecord(workerRates, normalizeNumericInput)));

      setShowRatesModal(false);
      const isOfflineSave =
        (labor && offlineQueue.consumeEnqueuedOffline(labor.id)) ||
        offlineQueue.consumeEnqueuedOffline(`${siteId}_${selectedDate}`) ||
        !networkStatus.getNetworkState().isConnected;
      toast.success(
        isOfflineSave ? 'Saved locally' : 'Site Rates Updated',
        isOfflineSave ? 'Wage rates will sync when online.' : `Labour wage rates updated for ${siteName}`,
        undefined,
        attemptId,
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

  return {
    showRatesModal,
    setShowRatesModal,
    isSavingRates,
    hasRatesChanges,
    isRatesValid,
    handleOpenRatesModal,
    handleCloseRatesModal,
    handleSaveRates,
  };
}
