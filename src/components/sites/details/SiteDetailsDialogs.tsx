import React from 'react';
import { View, Text, StyleSheet, Pressable, Modal } from 'react-native';
import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { CheckCircle2, ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { SiteItem, MaterialItem } from '@/types/dashboard';
import { ExpenseWithSite } from '@/services/expenses';
import { CashTransactionRow } from '@/services/cashBook';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { formatCurrency } from '@/lib/finance';
import {
  getTodayLocalDateStr,
  getYesterdayLocalDateStr,
  formatDateHuman,
  formatDateDisplay,
} from '@/lib/dateUtils';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { SiteCoverImage } from '@/components/sites/SiteCoverImage';
import { SiteImageActionSheet } from '@/components/sites/SiteImageActionSheet';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { UiStyles } from '@/constants/uiStyles';
import { Colors, Spacing, Radius, Shadows } from '@/constants/theme';

interface SiteDetailsDialogsProps {
  site: SiteItem;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  // Delete material
  materialToDelete: MaterialItem | null;
  isDeletingMaterial: boolean;
  onConfirmDeleteMaterial: () => void;
  onCancelDeleteMaterial: () => void;
  // Delete expense
  expenseToDelete: ExpenseWithSite | null;
  isDeletingExpense: boolean;
  onConfirmDeleteExpense: () => void;
  onCancelDeleteExpense: () => void;
  // Delete site account entry
  accountEntryToDelete?: UnifiedLedgerItem | null;
  isDeletingAccountEntry?: boolean;
  onConfirmDeleteAccountEntry?: () => void;
  onCancelDeleteAccountEntry?: () => void;
  // Delete cash transaction
  cashToDelete?: CashTransactionRow | null;
  isDeletingCash?: boolean;
  onConfirmDeleteCash?: () => void;
  onCancelDeleteCash?: () => void;
  // Delete role
  roleToDelete: { key: string; label: string } | null;
  isDeletingRole: boolean;
  onConfirmDeleteRole: () => void;
  onCancelDeleteRole: () => void;
  // Delete site
  showConfirmDelete: boolean;
  isDeletingSite: boolean;
  onConfirmDeleteSite: () => void;
  onCancelDeleteSite: () => void;
  showDeleteSuccess: boolean;
  deletedSiteName: string;
  onCloseDeleteSuccess: () => void;
  // Errors
  attendanceError: string | null;
  onCloseAttendanceError: () => void;
  deleteError: string | null;
  onCloseDeleteError: () => void;
  // Complete site
  showCompleteConfirm: boolean;
  isUpdatingStatus: boolean;
  onCloseCompleteConfirm: () => void;
  onConfirmCompleteSite: () => void;
  // Date picker
  showDatePickerModal: boolean;
  onCloseDatePicker: () => void;
  // Photo sheet & preview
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
  const todayStr = getTodayLocalDateStr();
  const yesterdayStr = getYesterdayLocalDateStr();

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
        message={`Are you sure you want to delete "${expenseToDelete?.title || 'this expense'}"${expenseToDelete?.amount ? ` (₹${expenseToDelete.amount.toLocaleString('en-IN')})` : ''}?`}
        confirmText="Delete Expense"
        loading={isDeletingExpense}
        onConfirm={onConfirmDeleteExpense}
        onCancel={onCancelDeleteExpense}
      />

      {onConfirmDeleteAccountEntry && onCancelDeleteAccountEntry && (
        <ConfirmDeleteDialog
          visible={Boolean(accountEntryToDelete)}
          title="Delete Account Entry?"
          message={
            accountEntryToDelete
              ? `Are you sure you want to delete "${accountEntryToDelete.description}" (${formatCurrency(accountEntryToDelete.amount)})?`
              : ''
          }
          confirmText="Delete Entry"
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

      <ConfirmDeleteDialog
        visible={showRemovePhotoConfirm}
        title="Remove Site Photo?"
        message="This will remove the cover photo for this site."
        confirmText="Remove"
        loading={isRemovingPhoto}
        onConfirm={onConfirmRemovePhoto}
        onCancel={onCancelRemovePhoto}
      />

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

      <Modal
        visible={showCompleteConfirm}
        transparent
        animationType="fade"
        onRequestClose={onCloseCompleteConfirm}
      >
        <Pressable style={styles.modalOverlay} onPress={onCloseCompleteConfirm}>
          <Pressable style={styles.completeConfirmCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.completeConfirmIconWrap}>
              <CheckCircle2 size={32} color={Colors.light.success} />
            </View>
            <Text style={styles.completeConfirmTitle}>Mark Site as Completed?</Text>
            <Text style={styles.completeConfirmMessage}>
              {`Are you sure you want to mark "${site.name}" as completed?\n\nThis site will be archived from Active Sites on your dashboard. You can view all records under the Completed filter or reopen it at any time.`}
            </Text>

            <View style={styles.completeConfirmBtnRow}>
              <Pressable
                style={styles.completeConfirmCancelBtn}
                onPress={onCloseCompleteConfirm}
                disabled={isUpdatingStatus}
              >
                <Text style={styles.completeConfirmCancelText}>Cancel</Text>
              </Pressable>

              <Pressable
                style={styles.completeConfirmActionBtn}
                onPress={onConfirmCompleteSite}
                disabled={isUpdatingStatus}
              >
                <Text style={styles.completeConfirmActionText}>
                  {isUpdatingStatus ? 'Updating...' : 'Mark as Completed'}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={showDatePickerModal}
        transparent
        animationType="fade"
        onRequestClose={onCloseDatePicker}
      >
        <Pressable style={styles.modalOverlay} onPress={onCloseDatePicker}>
          <Pressable style={styles.datePickerCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Select Site Date</Text>
                <Text style={styles.modalDateSubtitle}>{formatDateDisplay(selectedDate)}</Text>
              </View>
              <Pressable onPress={onCloseDatePicker} hitSlop={8} style={styles.modalCloseBtn}>
                <X size={18} color={Colors.light.textSecondary} />
              </Pressable>
            </View>
            <View style={{ marginTop: 10 }}>
              <DateTimePicker
                mode="single"
                date={dayjs(selectedDate).toDate()}
                maxDate={dayjs().toDate()}
                styles={datePickerStyles}
                components={{
                  IconNext: <ChevronRight size={18} color={Colors.light.text} />,
                  IconPrev: <ChevronLeft size={18} color={Colors.light.text} />,
                }}
                onChange={(params: any) => {
                  if (params.date) {
                    const chosen = dayjs(params.date).format('YYYY-MM-DD');
                    onSelectDate(chosen > todayStr ? todayStr : chosen);
                    onCloseDatePicker();
                  }
                }}
              />
            </View>

            <View style={styles.modalDateFooter}>
              <Pressable
                style={[
                  styles.modalQuickDateChip,
                  selectedDate === todayStr && styles.modalQuickDateChipActive,
                ]}
                onPress={() => {
                  onSelectDate(todayStr);
                  onCloseDatePicker();
                }}
              >
                <Text
                  style={[
                    styles.modalQuickDateChipText,
                    selectedDate === todayStr && styles.modalQuickDateChipTextActive,
                  ]}
                >
                  Today
                </Text>
              </Pressable>

              <Pressable
                style={[
                  styles.modalQuickDateChip,
                  selectedDate === yesterdayStr && styles.modalQuickDateChipActive,
                ]}
                onPress={() => {
                  onSelectDate(yesterdayStr);
                  onCloseDatePicker();
                }}
              >
                <Text
                  style={[
                    styles.modalQuickDateChipText,
                    selectedDate === yesterdayStr && styles.modalQuickDateChipTextActive,
                  ]}
                >
                  Yesterday
                </Text>
              </Pressable>

              <Pressable style={styles.modalCancelDateBtn} onPress={onCloseDatePicker}>
                <Text style={styles.modalCancelDateBtnText}>Cancel</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <SiteImageActionSheet
        visible={photoSheetVisible}
        hasImage={Boolean(site.coverImagePath || site.imageUrl)}
        onClose={onClosePhotoSheet}
        onTakePhoto={onTakePhoto}
        onChooseGallery={onChooseGallery}
        onRemovePhoto={onRemovePhoto}
      />

      <Modal
        visible={photoPreviewVisible}
        transparent
        animationType="fade"
        onRequestClose={onClosePhotoPreview}
      >
        <View style={styles.fullPreviewBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close full screen preview"
            onPress={onClosePhotoPreview}
            style={styles.fullPreviewClose}
          >
            <X size={24} color={Colors.light.onPrimary} />
          </Pressable>
          <SiteCoverImage
            coverImagePath={site.coverImagePath}
            fallbackUrl={site.imageUrl}
            contentFit="contain"
            containerStyle={styles.fullPreviewImg}
          />
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  completeConfirmCard: {
    ...UiStyles.card,
    width: '90%',
    maxWidth: 400,
    padding: Spacing.xl,
    alignItems: 'center',
    ...Shadows.lg,
  },
  completeConfirmIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Colors.light.successBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  completeConfirmTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  completeConfirmMessage: {
    fontSize: 13,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: Spacing.lg,
  },
  completeConfirmBtnRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    width: '100%',
  },
  completeConfirmCancelBtn: {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 46,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  completeConfirmCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  completeConfirmActionBtn: {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 46,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completeConfirmActionText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.onPrimary,
    textAlign: 'center',
  },
  datePickerCard: {
    ...UiStyles.card,
    width: '100%',
    maxWidth: 380,
    padding: Spacing.lg,
    ...Shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
  },
  modalDateSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.brand,
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.surfaceMuted,
  },
  modalDateFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: Spacing.sm,
    marginTop: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  modalQuickDateChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  modalQuickDateChipActive: {
    backgroundColor: `${Colors.light.brand}15`,
    borderColor: Colors.light.brand,
  },
  modalQuickDateChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  modalQuickDateChipTextActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  modalCancelDateBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  modalCancelDateBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  fullPreviewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  fullPreviewClose: {
    position: 'absolute',
    top: 48,
    right: 20,
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  fullPreviewImg: {
    width: '100%',
    height: '75%',
  },
});
