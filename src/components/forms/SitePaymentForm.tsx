import React, { ComponentRef, useRef } from 'react';
import { TextInput } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';
import type { SitePaymentKind } from '@/lib/sitePaymentForm';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { useSitePaymentForm } from '@/hooks/sites/useSitePaymentForm';
import { FormScreen } from '@/components/ui/FormScreen';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { Button } from '@/components/ui/Button';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ExpenseFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { SitePaymentFormFields } from '@/components/forms/SitePaymentFormFields';

export interface SitePaymentFormProps {
  mode: 'create' | 'edit';
  entryKind?: SitePaymentKind;
  siteId?: string;
  siteName?: string;
  entryId?: string;
  fallbackPath?: string;
  onSuccess?: (item: UnifiedLedgerItem) => void;
}

export function SitePaymentForm({
  mode,
  entryKind: initialEntryKind,
  siteId: initialSiteId,
  siteName: initialSiteName,
  entryId,
  fallbackPath,
  onSuccess,
}: SitePaymentFormProps) {
  const amountInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const partyInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const form = useSitePaymentForm({
    mode,
    entryKind: initialEntryKind,
    siteId: initialSiteId,
    siteName: initialSiteName,
    entryId,
    fallbackPath,
    onSuccess,
  });

  if (form.isLoadingInitial) {
    return (
      <FormScreen
        title={`Edit ${form.kindLabel}`}
        subtitle="Loading payment details..."
        showBack
        fallback={form.fallbackRoute}
      >
        <ExpenseFormSkeleton />
      </FormScreen>
    );
  }

  if (form.isEdit && (form.notFound || form.invalidKindMessage)) {
    return (
      <FormScreen
        title={form.invalidKindMessage ? 'Invalid Entry Type' : 'Payment Not Found'}
        subtitle={
          form.invalidKindMessage
            ? 'Use the expense editor for expense records.'
            : 'This payment record is no longer available.'
        }
        showBack
        fallback={form.fallbackRoute}
      >
        <EmptyState
          title={form.invalidKindMessage ? 'Cannot edit as payment' : 'Payment not found'}
          description={
            form.invalidKindMessage ?? 'It may have been deleted or belongs to a removed site.'
          }
          actionLabel="Go Back"
          onAction={form.navigateBack}
        />
      </FormScreen>
    );
  }

  const showSiteBanner = Boolean(initialSiteId || form.isEdit);
  const showMutedDisabled = form.isSubmitDisabled && !form.saving;

  return (
    <FormScreen
      title={form.isEdit ? `Edit ${form.kindLabel}` : form.kindLabel}
      subtitle={
        form.isPaymentIn
          ? 'Record money received for this site.'
          : form.isLabourAdvance
            ? 'Record a labour advance deducted in Weekly Salary.'
            : 'Record non-expense money paid out from this site.'
      }
      showBack
      onBack={form.handleCancel}
      fallback={form.fallbackRoute}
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
            title={form.isEdit ? 'Save Changes' : `Save ${form.kindLabel}`}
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
      <SitePaymentFormFields
        isPaymentIn={form.isPaymentIn}
        isLabourAdvance={form.isLabourAdvance}
        isOffline={form.isOffline}
        kindLabel={form.kindLabel}
        saving={form.saving}
        showSiteBanner={showSiteBanner}
        displaySiteName={form.displaySiteName}
        sitesLoading={form.sitesLoading}
        siteOptions={form.siteOptions}
        workGroupOptions={form.workGroupOptions}
        entryKind={form.entryKind}
        onEntryKindChange={form.setEntryKind}
        effectiveSiteId={form.effectiveSiteId}
        onSiteChange={form.setSiteId}
        paymentDate={form.paymentDate}
        onDateChange={form.setPaymentDate}
        description={form.description}
        onDescriptionChange={form.setDescription}
        descriptionSuggestions={form.descriptionSuggestions}
        amount={form.amount}
        onAmountChange={form.setAmount}
        workGroup={form.workGroup}
        onWorkGroupChange={form.setWorkGroup}
        partyName={form.partyName}
        onPartyNameChange={form.setPartyName}
        partySuggestions={form.partySuggestions}
        notes={form.notes}
        onNotesChange={form.setNotes}
        errors={form.errors}
        clearFieldError={form.clearFieldError}
        suggestionsLoading={form.suggestionsLoading}
        searchingField={form.searchingField}
        scheduleRemoteSearch={form.scheduleRemoteSearch}
        cancelPendingSearch={form.cancelPendingSearch}
        amountInputRef={amountInputRef}
        partyInputRef={partyInputRef}
      />

      <SuccessDialog
        visible={form.showSuccess}
        title={form.savedLocally ? 'Saved Locally' : form.isEdit ? 'Changes Saved' : `${form.kindLabel} Saved`}
        message={
          form.savedLocally
            ? `"${form.savedTitle || form.kindLabel}" has been saved offline and will sync automatically when connected.`
            : form.isEdit
              ? `"${form.savedTitle || form.kindLabel}" has been updated.`
              : `"${form.savedTitle || form.kindLabel}" has been recorded.`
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
