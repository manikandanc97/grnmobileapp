import React from 'react';
import { View } from 'react-native';
import { CheckCircle2 } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { DialogModal } from '@/components/ui/DialogModal';
import { useTheme } from '@/hooks/use-theme';
import { SiteItem, MaterialItem } from '@/types/dashboard';
import { ExpenseWithSite } from '@/services/expenses';
import { CashTransactionRow } from '@/services/cashBook';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import type { SiteLaborDailyRow } from '@/types/database';
import { formatCurrency } from '@/lib/finance';
import { formatDateHuman, formatDateDisplay } from '@/lib/dateUtils';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { SiteDatePickerModal } from '@/components/sites/details/SiteDatePickerModal';
import { SitePhotoDialogs } from '@/components/sites/details/SitePhotoDialogs';
import { IconSizes } from '@/constants/theme';

interface SiteDetailsDialogsProps {
  site: SiteItem;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  materialToDelete: MaterialItem | null;
  isDeletingMaterial: boolean;
  onConfirmDeleteMaterial: () => void;
  onCancelDeleteMaterial: () => void;
  expenseToDelete: ExpenseWithSite | null;
  isDeletingExpense: boolean;
  onConfirmDeleteExpense: () => void;
  onCancelDeleteExpense: () => void;
  accountEntryToDelete?: UnifiedLedgerItem | null;
  isDeletingAccountEntry?: boolean;
  onConfirmDeleteAccountEntry?: () => void;
  onCancelDeleteAccountEntry?: () => void;
  cashToDelete?: CashTransactionRow | null;
  isDeletingCash?: boolean;
  onConfirmDeleteCash?: () => void;
  onCancelDeleteCash?: () => void;
  roleToDelete: { key: string; label: string } | null;
  isDeletingRole: boolean;
  onConfirmDeleteRole: () => void;
  onCancelDeleteRole: () => void;
  laborToDelete?: SiteLaborDailyRow | null;
  isDeletingLabor?: boolean;
  onConfirmDeleteLabor?: () => void;
  onCancelDeleteLabor?: () => void;
  showConfirmDelete: boolean;
  isDeletingSite: boolean;
  onConfirmDeleteSite: () => void;
  onCancelDeleteSite: () => void;
  showDeleteSuccess: boolean;
  deletedSiteName: string;
  onCloseDeleteSuccess: () => void;
  attendanceError: string | null;
  onCloseAttendanceError: () => void;
  deleteError: string | null;
  onCloseDeleteError: () => void;
  showCompleteConfirm: boolean;
  isUpdatingStatus: boolean;
  onCloseCompleteConfirm: () => void;
  onConfirmCompleteSite: () => void;
  showDatePickerModal: boolean;
  workedDates?: ReadonlySet<string>;
  onCloseDatePicker: () => void;
  photoSheetVisible: boolean;
  onClosePhotoSheet: () => void;
  onTakePhoto: () => void;
  onChooseGallery: () => void;
  onRemovePhoto: () => void;
  showRemovePhotoConfirm: boolean;
  isRemovingPhoto: boolean;
  onConfirmRemovePhoto: () => void;
  onCancelRemovePhoto: () => void;
  photoPreviewVisible: boolean;
  onClosePhotoPreview: () => void;
}

export function SiteDetailsDialogs({
  site,
  selectedDate,
  onSelectDate,
  materialToDelete,
  isDeletingMaterial,
  onConfirmDeleteMaterial,
  onCancelDeleteMaterial,
  expenseToDelete,
  isDeletingExpense,
  onConfirmDeleteExpense,
  onCancelDeleteExpense,
  accountEntryToDelete,
  isDeletingAccountEntry = false,
  onConfirmDeleteAccountEntry,
  onCancelDeleteAccountEntry,
  cashToDelete,
  isDeletingCash = false,
  onConfirmDeleteCash,
  onCancelDeleteCash,
  roleToDelete,
  isDeletingRole,
  onConfirmDeleteRole,
  onCancelDeleteRole,
  laborToDelete,
  isDeletingLabor = false,
  onConfirmDeleteLabor,
  onCancelDeleteLabor,
  showConfirmDelete,
  isDeletingSite,
  onConfirmDeleteSite,
  onCancelDeleteSite,
  showDeleteSuccess,
  deletedSiteName,
  onCloseDeleteSuccess,
  attendanceError,
  onCloseAttendanceError,
  deleteError,
  onCloseDeleteError,
  showCompleteConfirm,
  isUpdatingStatus,
  onCloseCompleteConfirm,
  onConfirmCompleteSite,
  showDatePickerModal,
  workedDates,
  onCloseDatePicker,
  photoSheetVisible,
  onClosePhotoSheet,
  onTakePhoto,
  onChooseGallery,
  onRemovePhoto,
  showRemovePhotoConfirm,
  isRemovingPhoto,
  onConfirmRemovePhoto,
  onCancelRemovePhoto,
  photoPreviewVisible,
  onClosePhotoPreview,
}: SiteDetailsDialogsProps) {
  const theme = useTheme();

  return (
    <>
      <ConfirmDeleteDialog
        visible={Boolean(materialToDelete)}
        title="Delete Material?"
        message={`Are you sure you want to delete "${materialToDelete?.name}" from this site?`}
        confirmText="Delete Material"
        loading={isDeletingMaterial}
        onConfirm={onConfirmDeleteMaterial}
        onCancel={onCancelDeleteMaterial}
      />

      <ConfirmDeleteDialog
        visible={Boolean(expenseToDelete)}
        title="Delete Expense?"
        message={`Are you sure you want to delete "${expenseToDelete?.title || 'this expense'}"${expenseToDelete?.amount ? ` (${formatCurrency(expenseToDelete.amount)})` : ''}?`}
        confirmText="Delete Expense"
        loading={isDeletingExpense}
        onConfirm={onConfirmDeleteExpense}
        onCancel={onCancelDeleteExpense}
      />

      {onConfirmDeleteAccountEntry && onCancelDeleteAccountEntry && (
        <ConfirmDeleteDialog
          visible={Boolean(accountEntryToDelete)}
          title={
            accountEntryToDelete?.source === 'site_labor_daily'
              ? "Delete Day's Attendance?"
              : 'Delete Account Entry?'
          }
          message={
            accountEntryToDelete
              ? accountEntryToDelete.source === 'site_labor_daily'
                ? `Are you sure you want to delete the entire day's labour attendance for ${formatDateDisplay(accountEntryToDelete.date)} (${formatCurrency(accountEntryToDelete.amount)})? This will permanently remove all worker counts and wages recorded for this date.`
                : accountEntryToDelete.entryKind === 'labour_settlement'
                  ? `Delete "${accountEntryToDelete.description}" (${formatCurrency(accountEntryToDelete.amount)})?\n\nThis removes only the app payment record—restoring the unpaid Weekly Salary obligation and recalculating Total Expense and Cash Balance. It does not reverse any real-world cash or bank transfer.`
                  : `Are you sure you want to delete "${accountEntryToDelete.description}" (${formatCurrency(accountEntryToDelete.amount)})?`
              : ''
          }
          confirmText={
            accountEntryToDelete?.source === 'site_labor_daily'
              ? 'Delete Attendance'
              : 'Delete Entry'
          }
          loading={isDeletingAccountEntry}
          onConfirm={onConfirmDeleteAccountEntry}
          onCancel={onCancelDeleteAccountEntry}
        />
      )}

      {onConfirmDeleteCash && onCancelDeleteCash && (
        <ConfirmDeleteDialog
          visible={Boolean(cashToDelete)}
          title="Delete Transaction?"
          message={
            cashToDelete
              ? `Delete "${cashToDelete.particulars}" (${cashToDelete.transaction_type === 'INWARD' ? '+' : '−'}${cashToDelete.amount})?\n\nThis will recalculate all affected balances.`
              : ''
          }
          confirmText="Delete"
          loading={isDeletingCash}
          onConfirm={onConfirmDeleteCash}
          onCancel={onCancelDeleteCash}
        />
      )}

      <ConfirmDeleteDialog
        visible={Boolean(roleToDelete)}
        title={`Remove ${roleToDelete?.label || 'Workers'}?`}
        message={`Are you sure you want to remove ${roleToDelete?.label || 'these workers'} from today's attendance (${formatDateHuman(selectedDate)})?`}
        confirmText="Remove Workers"
        loading={isDeletingRole}
        onConfirm={onConfirmDeleteRole}
        onCancel={onCancelDeleteRole}
      />

      {onConfirmDeleteLabor && onCancelDeleteLabor && (
        <ConfirmDeleteDialog
          visible={Boolean(laborToDelete)}
          title="Delete Attendance?"
          message={
            laborToDelete
              ? `Are you sure you want to delete all labour attendance recorded for ${formatDateHuman(laborToDelete.work_date)}?`
              : ''
          }
          confirmText="Delete Attendance"
          loading={isDeletingLabor}
          onConfirm={onConfirmDeleteLabor}
          onCancel={onCancelDeleteLabor}
        />
      )}

      <ConfirmDeleteDialog
        visible={showConfirmDelete}
        title="Delete Site?"
        message={`Are you sure you want to delete "${site.name}"?\nAll related site information will be safely preserved in history, but will no longer appear in the active project list.`}
        confirmText="Delete Site"
        loading={isDeletingSite}
        onConfirm={onConfirmDeleteSite}
        onCancel={onCancelDeleteSite}
      />

      <SuccessDialog
        visible={showDeleteSuccess}
        title="Site Deleted"
        message={`"${deletedSiteName || 'Site'}" has been successfully removed.`}
        buttonText="Done"
        onClose={onCloseDeleteSuccess}
      />

      <ErrorDialog
        visible={Boolean(attendanceError)}
        title="Attendance not saved"
        message={attendanceError || 'Unable to save attendance.'}
        closeText="Back to attendance"
        onClose={onCloseAttendanceError}
      />

      <ErrorDialog
        visible={Boolean(deleteError)}
        message={deleteError || 'Failed to delete site.'}
        onClose={onCloseDeleteError}
        onRetry={onConfirmDeleteSite}
      />

      <DialogModal
        visible={showCompleteConfirm}
        onDismiss={onCloseCompleteConfirm}
        dismissable={!isUpdatingStatus}
      >
        <View className="w-15 h-15 rounded-full bg-success-bg items-center justify-center self-center mb-md">
          <CheckCircle2 size={IconSizes.xl} color={theme.success} />
        </View>
        <Text variant="h4" className="text-heading text-center mb-sm" accessibilityRole="header">
          Mark Site as Completed?
        </Text>
        <Text variant="default" className="text-foreground-secondary text-center mb-lg">
          {`Are you sure you want to mark "${site.name}" as completed?\n\nThis site will be archived from Active Sites on your dashboard. You can view all records under the Completed filter or reopen it at any time.`}
        </Text>

        <View className="flex-row gap-smd">
          <Button
            title="Cancel"
            variant="secondary"
            onPress={onCloseCompleteConfirm}
            disabled={isUpdatingStatus}
            icon={<AppIcon name="close" size={IconSizes.sm} tone="default" />}
            className="flex-1"
          />
          <Button
            title="Mark as Completed"
            loading={isUpdatingStatus}
            loadingText="Updating..."
            onPress={onConfirmCompleteSite}
            disabled={isUpdatingStatus}
            icon={<AppIcon name="confirm" size={IconSizes.sm} tone="onPrimary" />}
            className="flex-1 bg-success"
          />
        </View>
      </DialogModal>

      <SiteDatePickerModal
        visible={showDatePickerModal}
        selectedDate={selectedDate}
        siteStartDate={site.startDate}
        workedDates={workedDates}
        onSelectDate={onSelectDate}
        onClose={onCloseDatePicker}
      />

      <SitePhotoDialogs
        site={site}
        photoSheetVisible={photoSheetVisible}
        onClosePhotoSheet={onClosePhotoSheet}
        onTakePhoto={onTakePhoto}
        onChooseGallery={onChooseGallery}
        onRemovePhoto={onRemovePhoto}
        showRemovePhotoConfirm={showRemovePhotoConfirm}
        isRemovingPhoto={isRemovingPhoto}
        onConfirmRemovePhoto={onConfirmRemovePhoto}
        onCancelRemovePhoto={onCancelRemovePhoto}
        photoPreviewVisible={photoPreviewVisible}
        onClosePhotoPreview={onClosePhotoPreview}
      />
    </>
  );
}
