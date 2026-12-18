import React, { ComponentRef, useRef } from 'react';
import { TextInput } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';
import { ExpenseWithSite, ExpenseInsert } from '@/services/expenses';
import { useExpenseForm } from '@/hooks/expenses/useExpenseForm';
import { FormScreen } from '@/components/ui/FormScreen';
import { ExpenseFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { Button } from '@/components/ui/Button';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ExpenseFormFields } from '@/components/forms/ExpenseFormFields';

export interface ExpenseFormProps {
  mode: 'create' | 'edit';
  expenseId?: string;
  lockSite?: boolean;
  initialData?: Partial<ExpenseInsert>;
  onSuccess?: (expense: ExpenseWithSite) => void;
}

export function ExpenseForm({
  mode,
  expenseId,
  lockSite = false,
  initialData,
  onSuccess,
}: ExpenseFormProps) {
  const amountInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const vendorInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const referenceInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const notesInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const form = useExpenseForm({ mode, expenseId, initialData, onSuccess });

  if (form.isLoadingInitial) {
    return (
      <FormScreen
        title="Edit Expense"
        subtitle="Update the expense details."
        showBack
        fallback="/(app)/expenses"
      >
        <ExpenseFormSkeleton />
      </FormScreen>
    );
  }

  if (form.isEdit && form.notFound) {
    return (
      <FormScreen
        title="Expense Not Found"
        subtitle="This expense record is no longer available."
        showBack
        fallback="/(app)/expenses"
      >
        <EmptyState
          title="Expense not found"
          description="It may have been deleted or belongs to a removed site."
          actionLabel="Go Back"
          onAction={form.navigateBack}
        />
      </FormScreen>
    );
  }

  const showMutedDisabled = form.isSubmitDisabled && !form.saving;

  return (
    <FormScreen
      title={form.isEdit ? 'Edit Expense' : 'Add Expense'}
      subtitle={
        form.isEdit
          ? 'Update the expense details.'
          : 'Choose a site and record what you spent.'
      }
      showBack
      onBack={form.handleCancel}
      fallback="/(app)/expenses"
      bottomBar={
        <BottomActionBar>
          <Button
            title="Cancel"
            variant="outline"
            icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
            onPress={form.handleCancel}
            disabled={form.saving}
            className="flex-1"
          />
          <Button
            title={form.isEdit ? 'Save Changes' : 'Save Expense'}
            variant="primary"
            icon={
              <AppIcon
                name="save"
                size={IconSizes.sm}
                tone={showMutedDisabled ? 'muted' : 'onPrimary'}
              />
            }
            onPress={form.handleSave}
            loading={form.saving}
            disabled={form.isSubmitDisabled}
            className={cn(
              'flex-1',
              showMutedDisabled && 'bg-surface-muted border border-border opacity-100',
            )}
            textClassName={showMutedDisabled ? 'text-muted' : undefined}
          />
        </BottomActionBar>
      }
    >
      <ExpenseFormFields
        isEdit={form.isEdit}
        lockSite={lockSite}
        saving={form.saving}
        sitesLoading={form.sitesLoading}
        siteOptions={form.siteOptions}
        title={form.title}
        onTitleChange={form.setTitle}
        amount={form.amount}
        onAmountChange={form.setAmount}
        category={form.category}
        onCategoryChange={form.setCategory}
        effectiveSiteId={form.effectiveSiteId}
        onSiteChange={form.setSiteId}
        paymentStatus={form.paymentStatus}
        onPaymentStatusChange={form.setPaymentStatus}
        expenseDate={form.expenseDate}
        onExpenseDateChange={form.setExpenseDate}
        vendor={form.vendor}
        onVendorChange={form.setVendor}
        reference={form.reference}
        onReferenceChange={form.setReference}
        notes={form.notes}
        onNotesChange={form.setNotes}
        errors={form.errors}
        clearFieldError={form.clearFieldError}
        amountInputRef={amountInputRef}
        vendorInputRef={vendorInputRef}
        referenceInputRef={referenceInputRef}
        notesInputRef={notesInputRef}
      />

      <SuccessDialog
        visible={form.showSuccess}
        title={form.savedLocally ? 'Saved Locally' : form.isEdit ? 'Changes Saved' : 'Expense Added'}
        message={
          form.savedLocally
            ? `"${form.savedExpenseTitle || 'Expense'}" has been saved to this device and will sync automatically once an internet connection is available.`
            : form.isEdit
              ? `"${form.savedExpenseTitle || 'Expense'}" has been updated.`
              : `"${form.savedExpenseTitle || 'Expense'}" has been successfully recorded.`
        }
        buttonText="Done"
        onClose={form.handleSuccessClose}
      />

      <ErrorDialog
        visible={Boolean(form.errorDialogMessage)}
        message={form.errorDialogMessage || 'Something went wrong.'}
        onClose={form.dismissErrorDialog}
        onRetry={form.errorKind === 'save' ? form.handleSave : undefined}
      />
    </FormScreen>
  );
}
