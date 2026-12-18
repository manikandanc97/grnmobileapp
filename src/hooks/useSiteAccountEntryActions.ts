import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import type { SiteLaborDailyRow, WeeklyLabourSettlementRow } from '@/types/database';
import type { SiteItem } from '@/types/dashboard';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { getLedgerEntryCapabilities } from '@/lib/siteAccountsLedger';
import { isSitePaymentEntryKind } from '@/lib/sitePaymentForm';
import { safePush } from '@/lib/navigationHistory';
import { toast } from '@/lib/toast';

export interface EntryModalState {
  visible: boolean;
  mode: 'create' | 'edit';
  entryId?: string;
}

export function useSiteAccountEntryActions(params: {
  site: SiteItem | null;
  settlements: WeeklyLabourSettlementRow[];
  allocatedAdvanceIds: Set<string>;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  labor: SiteLaborDailyRow | null;
  laborLoading: boolean;
  laborEnabled?: boolean;
  onRequestLaborEdit?: () => void;
  setIsEditingAttendance: (val: boolean) => void;
  onOpenLabourModal: (workKey?: string) => void;
}) {
  const {
    site,
    settlements,
    allocatedAdvanceIds,
    selectedDate,
    setSelectedDate,
    labor,
    laborLoading,
    laborEnabled = true,
    onRequestLaborEdit,
    setIsEditingAttendance,
    onOpenLabourModal,
  } = params;

  const [expenseModalState, setExpenseModalState] = useState<EntryModalState>({
    visible: false,
    mode: 'create',
  });
  const [receiptModalState, setReceiptModalState] = useState<EntryModalState>({
    visible: false,
    mode: 'create',
  });
  const [accountEntryToDelete, setAccountEntryToDelete] = useState<UnifiedLedgerItem | null>(null);
  const [settlementToReverse, setSettlementToReverse] = useState<WeeklyLabourSettlementRow | null>(null);
  const pendingLabourEditRef = useRef<{ date: string; workKey?: string } | null>(null);
  const latestLabourStateRef = useRef({ selectedDate, labor, laborLoading });

  useEffect(() => {
    latestLabourStateRef.current = { selectedDate, labor, laborLoading };
  }, [selectedDate, labor, laborLoading]);

  useEffect(() => {
    const pending = pendingLabourEditRef.current;
    if (!pending) return;
    if (!laborEnabled || selectedDate !== pending.date || laborLoading) return;
    if (labor && labor.work_date !== pending.date) return;
    pendingLabourEditRef.current = null;
    onOpenLabourModal(pending.workKey);
  }, [laborEnabled, selectedDate, laborLoading, labor, onOpenLabourModal]);

  const handleEditEntry = useCallback(
    (entry: UnifiedLedgerItem) => {
      if (!site) return;
      const capabilities = getLedgerEntryCapabilities(entry, {
        isSiteReadOnly: site.status === 'Completed',
        settlements,
        allocatedAdvanceIds,
      });
      if (!capabilities.canEdit) {
        toast.info('Read-Only Entry', capabilities.readOnlyReason ?? 'This entry cannot be edited.');
        return;
      }
      if (entry.source === 'site_labor_daily') {
        const {
          selectedDate: currentSelectedDate,
          labor: currentLabor,
          laborLoading: currentLaborLoading,
        } = latestLabourStateRef.current;
        const targetDate = entry.date || currentSelectedDate;
        setIsEditingAttendance(false);
        if (
          laborEnabled &&
          targetDate === currentSelectedDate &&
          !currentLaborLoading &&
          (!currentLabor || currentLabor.work_date === targetDate)
        ) {
          onOpenLabourModal(entry.labourMeta?.workKey);
        } else {
          pendingLabourEditRef.current = {
            date: targetDate,
            workKey: entry.labourMeta?.workKey,
          };
          onRequestLaborEdit?.();
          setSelectedDate(targetDate);
        }
        return;
      }
      if (entry.entryKind === 'labour_advance') {
        setExpenseModalState({ visible: true, mode: 'edit', entryId: entry.sourceId });
        return;
      }
      if (entry.entryKind === 'payment_in') {
        setReceiptModalState({ visible: true, mode: 'edit', entryId: entry.sourceId });
        return;
      }
      if (isSitePaymentEntryKind(entry.entryKind)) {
        safePush(router, {
          pathname: '/(app)/sites/site-payment',
          params: {
            id: entry.sourceId,
            siteId: site.id,
            siteName: site.name,
            kind: entry.entryKind,
          },
        });
        return;
      }
      setExpenseModalState({ visible: true, mode: 'edit', entryId: entry.sourceId });
    },
    [
      site,
      settlements,
      allocatedAdvanceIds,
      laborEnabled,
      onRequestLaborEdit,
      setSelectedDate,
      setIsEditingAttendance,
      onOpenLabourModal,
    ],
  );

  const handleRequestDeleteEntry = useCallback(
    (entry: UnifiedLedgerItem) => {
      if (!site) return;
      const capabilities = getLedgerEntryCapabilities(entry, {
        isSiteReadOnly: site.status === 'Completed',
        settlements,
        allocatedAdvanceIds,
      });
      if (!capabilities.canDelete) {
        toast.info('Read-Only Entry', capabilities.readOnlyReason ?? 'This entry cannot be deleted.');
        return;
      }
      setAccountEntryToDelete(entry);
    },
    [site, settlements, allocatedAdvanceIds],
  );

  return {
    expenseModalState,
    setExpenseModalState,
    receiptModalState,
    setReceiptModalState,
    accountEntryToDelete,
    setAccountEntryToDelete,
    settlementToReverse,
    setSettlementToReverse,
    handleEditEntry,
    handleRequestDeleteEntry,
  };
}
