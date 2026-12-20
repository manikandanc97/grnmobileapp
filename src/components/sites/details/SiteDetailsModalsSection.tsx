import React, { useMemo, useState } from 'react';
import type { SiteLaborDailyRow, WeeklyLabourSettlementRow } from '@/types/database';
import { calculateRecordLaborCount } from '@/services/siteLabor';
import type { SiteItem } from '@/types/dashboard';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { formatCurrency } from '@/lib/finance';
import { formatCompactWeekRangeLabel } from '@/lib/weeklySalaryCalculations';
import { reverseWeeklyLabourSettlement } from '@/services/weeklySalary';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import type { EntryModalState } from '@/hooks/useSiteAccountEntryActions';
import type { useSiteLabourState } from '@/hooks/useSiteLabourState';
import type { useSiteActions } from '@/hooks/useSiteActions';
import { SiteRatesModal } from '@/components/sites/details/SiteRatesModal';
import { SiteLabourModal } from '@/components/sites/details/SiteLabourModal';
import { SiteQuickExpenseModal } from '@/components/sites/details/SiteQuickExpenseModal';
import { SiteReceiptModal } from '@/components/sites/details/SiteReceiptModal';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SiteDetailsDialogs } from '@/components/sites/details/SiteDetailsDialogs';

interface SiteDetailsModalsSectionProps {
  site: SiteItem;
  selectedDate: string;
  laborHistory?: readonly SiteLaborDailyRow[];
  onSelectDate: (date: string) => void;
  showDatePickerModal: boolean;
  onCloseDatePicker: () => void;
  labourState: ReturnType<typeof useSiteLabourState>;
  siteActions: ReturnType<typeof useSiteActions>;
  expenseModalState: EntryModalState;
  onCloseExpenseModal: () => void;
  receiptModalState: EntryModalState;
  onCloseReceiptModal: () => void;
  accountEntryToDelete: UnifiedLedgerItem | null;
  onClearAccountEntryToDelete: () => void;
  onDeleteAccountEntry: (entry: UnifiedLedgerItem) => Promise<void>;
  settlementToReverse: WeeklyLabourSettlementRow | null;
  onClearSettlementToReverse: () => void;
  refetchBudget: () => Promise<void>;
  refetchLabor: () => Promise<unknown>;
}

export function SiteDetailsModalsSection({
  site,
  selectedDate,
  laborHistory,
  onSelectDate,
  showDatePickerModal,
  onCloseDatePicker,
  labourState,
  siteActions,
  expenseModalState,
  onCloseExpenseModal,
  receiptModalState,
  onCloseReceiptModal,
  accountEntryToDelete,
  onClearAccountEntryToDelete,
  onDeleteAccountEntry,
  settlementToReverse,
  onClearSettlementToReverse,
  refetchBudget,
  refetchLabor,
}: SiteDetailsModalsSectionProps) {
  const [isDeletingAccountEntry, setIsDeletingAccountEntry] = useState(false);
  const [isReversingSettlement, setIsReversingSettlement] = useState(false);

  const workedDates = useMemo(() => {
    const dates = new Set<string>();
    if (!laborHistory) return dates;
    for (const row of laborHistory) {
      if (row.work_date && calculateRecordLaborCount(row) > 0) {
        dates.add(row.work_date.slice(0, 10));
      }
    }
    return dates;
  }, [laborHistory]);

  const handleConfirmReverseSettlement = async () => {
    if (!settlementToReverse || isReversingSettlement) return;
    setIsReversingSettlement(true);
    try {
      await reverseWeeklyLabourSettlement({
        settlement: settlementToReverse,
        reason: 'Admin deleted weekly salary entry',
      });
      onClearSettlementToReverse();
      toast.success(
        'Weekly Salary Deleted',
        'Recorded payment removed and remaining salary restored.',
      );
      await Promise.all([refetchBudget(), refetchLabor()]);
    } catch (err) {
      toast.error(
        'Delete Failed',
        parseAppError(err, 'Could not delete weekly salary entry.').message,
      );
    } finally {
      setIsReversingSettlement(false);
    }
  };

  const handleConfirmDeleteAccountEntry = async () => {
    if (!accountEntryToDelete || isDeletingAccountEntry) return;
    const target = accountEntryToDelete;
    setIsDeletingAccountEntry(true);
    try {
      await onDeleteAccountEntry(target);
      onClearAccountEntryToDelete();
      await refetchBudget();
      if (target.source === 'site_labor_daily') {
        await refetchLabor();
      }
    } catch (err) {
      toast.error(
        'Delete Failed',
        parseAppError(err, 'Could not delete entry.').message,
      );
    } finally {
      setIsDeletingAccountEntry(false);
    }
  };

  const hasAnyDialogOpen = Boolean(
    accountEntryToDelete ||
      labourState.roleToDelete ||
      labourState.laborToDelete ||
      siteActions.showConfirmDelete ||
      siteActions.showDeleteSuccess ||
      labourState.attendanceError ||
      siteActions.deleteError ||
      siteActions.showCompleteConfirm ||
      showDatePickerModal ||
      siteActions.photoSheetVisible ||
      siteActions.showRemovePhotoConfirm ||
      siteActions.photoPreviewVisible,
  );

  return (
    <>
      {labourState.showRatesModal ? (
        <SiteRatesModal
          visible={labourState.showRatesModal}
          siteName={site.name}
          workerRates={labourState.workerRates}
          isSaving={labourState.isSavingRates}
          isSaveDisabled={!labourState.hasRatesChanges || !labourState.isRatesValid}
          onChangeRate={(roleKey, val) =>
            labourState.setWorkerRates((prev) => ({ ...prev, [roleKey]: val }))
          }
          onClose={labourState.handleCloseRatesModal}
          onSave={labourState.handleSaveRates}
        />
      ) : null}

      {labourState.showLabourModal ? (
        <SiteLabourModal
          visible={labourState.showLabourModal}
          selectedDate={selectedDate}
          siteName={site.name}
          modalTrade={labourState.modalTrade}
          modalShift={labourState.modalShift}
          workerCounts={labourState.workerCounts}
          workerShiftCounts={labourState.workerShiftCounts}
          workerRates={labourState.workerRates}
          customWorkPresets={labourState.customWorkPresets}
          customWorkCounts={labourState.customWorkCounts}
          customWorkShiftCounts={labourState.customWorkShiftCounts}
          customWorkRates={labourState.customWorkRates}
          rateEditorRoleKey={labourState.rateEditorRoleKey}
          modalTotalWorkers={labourState.modalTotalWorkers}
          modalTotalWages={labourState.modalTotalWages}
          isSaving={labourState.isSavingAttendance}
          isSaveDisabled={!labourState.hasLabourChanges || !labourState.isLabourRatesValid}
          hasUnsavedChanges={labourState.hasLabourChanges}
          onSelectTrade={labourState.setModalTrade}
          onSelectShift={labourState.setModalShift}
          onChangeWorkerCount={labourState.handleChangeWorkerCount}
          onToggleRateEditor={labourState.setRateEditorRoleKey}
          onChangeWorkerRate={labourState.handleChangeAnyWorkerRate}
          onAddCustomWork={labourState.handleAddCustomWork}
          onClose={labourState.handleCloseLabourModal}
          onSave={labourState.handleSaveAttendance}
        />
      ) : null}

      <SiteQuickExpenseModal
        visible={expenseModalState.visible}
        mode={expenseModalState.mode}
        siteId={site.id}
        siteName={site.name}
        entryId={expenseModalState.entryId}
        onClose={onCloseExpenseModal}
        onSaved={refetchBudget}
      />

      <SiteReceiptModal
        visible={receiptModalState.visible}
        mode={receiptModalState.mode}
        siteId={site.id}
        siteName={site.name}
        entryId={receiptModalState.entryId}
        onClose={onCloseReceiptModal}
        onSaved={refetchBudget}
      />

      {settlementToReverse ? (
        <ConfirmDeleteDialog
          visible
          title="Delete Weekly Salary Entry?"
          message={`Delete the ${formatCurrency(settlementToReverse.net_paid)} weekly salary entry (${formatCompactWeekRangeLabel(settlementToReverse.week_start, settlementToReverse.week_end)})? This only removes the recorded payment in the app, not an actual bank or cash transfer. Linked advance allocations and remaining salary will be restored so you can record the payment again.`}
          confirmText="Delete Entry"
          loading={isReversingSettlement}
          onConfirm={handleConfirmReverseSettlement}
          onCancel={() => {
            if (!isReversingSettlement) onClearSettlementToReverse();
          }}
        />
      ) : null}

      {hasAnyDialogOpen ? (
        <SiteDetailsDialogs
          site={site}
          selectedDate={selectedDate}
          onSelectDate={onSelectDate}
          materialToDelete={null}
          isDeletingMaterial={false}
          onConfirmDeleteMaterial={() => {}}
          onCancelDeleteMaterial={() => {}}
          expenseToDelete={null}
          isDeletingExpense={false}
          onConfirmDeleteExpense={() => {}}
          onCancelDeleteExpense={() => {}}
          accountEntryToDelete={accountEntryToDelete}
          isDeletingAccountEntry={isDeletingAccountEntry}
          onConfirmDeleteAccountEntry={handleConfirmDeleteAccountEntry}
          onCancelDeleteAccountEntry={() => {
            if (!isDeletingAccountEntry) onClearAccountEntryToDelete();
          }}
          roleToDelete={labourState.roleToDelete}
          isDeletingRole={labourState.isDeletingRole}
          onConfirmDeleteRole={labourState.handleConfirmDeleteRole}
          onCancelDeleteRole={() => labourState.setRoleToDelete(null)}
          laborToDelete={labourState.laborToDelete}
          isDeletingLabor={labourState.isDeletingLabor}
          onConfirmDeleteLabor={labourState.handleConfirmDeleteLabor}
          onCancelDeleteLabor={() => labourState.setLaborToDelete(null)}
          showConfirmDelete={siteActions.showConfirmDelete}
          isDeletingSite={siteActions.isDeleting}
          onConfirmDeleteSite={siteActions.handleDeleteConfirm}
          onCancelDeleteSite={() => siteActions.setShowConfirmDelete(false)}
          showDeleteSuccess={siteActions.showDeleteSuccess}
          deletedSiteName={siteActions.deletedSiteName}
          onCloseDeleteSuccess={siteActions.handleDeleteSuccessClose}
          attendanceError={labourState.attendanceError}
          onCloseAttendanceError={() => labourState.setAttendanceError(null)}
          deleteError={siteActions.deleteError}
          onCloseDeleteError={() => siteActions.setDeleteError(null)}
          showCompleteConfirm={siteActions.showCompleteConfirm}
          isUpdatingStatus={siteActions.isUpdatingStatus}
          onCloseCompleteConfirm={() => siteActions.setShowCompleteConfirm(false)}
          onConfirmCompleteSite={() => siteActions.handleToggleSiteStatus('Completed')}
          showDatePickerModal={showDatePickerModal}
          workedDates={workedDates}
          onCloseDatePicker={onCloseDatePicker}
          photoSheetVisible={siteActions.photoSheetVisible}
          onClosePhotoSheet={() => siteActions.setPhotoSheetVisible(false)}
          onTakePhoto={() => siteActions.handleUploadPhoto('camera')}
          onChooseGallery={() => siteActions.handleUploadPhoto('gallery')}
          onRemovePhoto={siteActions.handleRemovePhoto}
          showRemovePhotoConfirm={siteActions.showRemovePhotoConfirm}
          isRemovingPhoto={siteActions.uploadingCover}
          onConfirmRemovePhoto={siteActions.handleConfirmRemovePhoto}
          onCancelRemovePhoto={() => siteActions.setShowRemovePhotoConfirm(false)}
          photoPreviewVisible={siteActions.photoPreviewVisible}
          onClosePhotoPreview={() => siteActions.setPhotoPreviewVisible(false)}
        />
      ) : null}
    </>
  );
}
