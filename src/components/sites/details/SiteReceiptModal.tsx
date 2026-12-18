import React, { ComponentRef, useMemo, useRef } from 'react';
import { TextInput, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { useSiteReceiptForm } from '@/hooks/sites/useSiteReceiptForm';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { FormContext, type FormContextValue } from '@/components/ui/KeyboardAwareForm';
import { ExpenseFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { SiteReceiptFormFields } from '@/components/sites/details/SiteReceiptFormFields';

export interface SiteReceiptModalProps {
  visible: boolean;
  mode: 'create' | 'edit';
  siteId?: string;
  siteName: string;
  entryId?: string;
  onClose: () => void;
  onSaved?: (item: UnifiedLedgerItem) => void | Promise<void>;
}

export function SiteReceiptModal(props: SiteReceiptModalProps) {
  if (!props.visible) return null;
  return <SiteReceiptModalContent {...props} />;
}

function SiteReceiptModalContent({
  visible,
  mode,
  siteId,
  siteName,
  entryId,
  onClose,
  onSaved,
}: SiteReceiptModalProps) {
  const amountInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const descriptionInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const receivedFromInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const notesInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const form = useSiteReceiptForm({
    mode,
    siteId,
    entryId,
    onClose,
    onSaved,
  });

  const formContextValue = useMemo<FormContextValue>(
    () => ({
      registerField: () => {},
      unregisterField: () => {},
      onFieldFocus: () => {},
      onFieldBlur: () => {},
      scrollToField: () => {},
    }),
    [],
  );

  const showMutedDisabled = form.isSubmitDisabled && !form.saving;

  const footer =
    !form.isLoadingInitial && !form.notFound ? (
      <View className="flex-row gap-smd">
        <Button
          title="Cancel"
          variant="outline"
          onPress={form.handleRequestClose}
          disabled={form.saving}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
          className="flex-1"
        />
        <Button
          title={form.isEdit ? 'Save Changes' : 'Receive Money'}
          onPress={form.handleSave}
          loading={form.saving}
          disabled={form.isSubmitDisabled}
          icon={
            <AppIcon
              name="save"
              size={IconSizes.sm}
              tone={showMutedDisabled ? 'muted' : 'onPrimary'}
            />
          }
          className={cn(
            'flex-1',
            showMutedDisabled && 'bg-surface-muted border border-border opacity-100',
          )}
          textClassName={showMutedDisabled ? 'text-muted' : undefined}
        />
      </View>
    ) : undefined;

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title={form.isEdit ? 'Edit Received Money' : 'Receive Money'}
        titleIcon={
          <AppIcon
            name={form.isEdit ? 'edit' : 'cashIn'}
            size={IconSizes.md}
            tone="success"
          />
        }
        subtitle={siteName}
        onClose={form.handleRequestClose}
        closeAccessibilityLabel="Close receipt form"
        dismissible={!form.saving}
        confirmOnDismiss={form.hasUnsavedChanges}
        scrollable
        keyboardAware
        footer={footer}
        testID="site-receipt-modal"
      >
        {form.isLoadingInitial ? (
          <View className="py-md">
            <ExpenseFormSkeleton />
          </View>
        ) : form.notFound ? (
          <EmptyState
            title="Receipt Not Found"
            description="This owner receipt could not be found or has been removed."
            actionLabel="Close"
            onAction={onClose}
          />
        ) : (
          <FormContext.Provider value={formContextValue}>
            <SiteReceiptFormFields
              isEdit={form.isEdit}
              isOffline={form.isOffline}
              saving={form.saving}
              hasOptionalValues={form.hasOptionalValues}
              amount={form.amount}
              onAmountChange={form.setAmount}
              receiptDate={form.receiptDate}
              onDateChange={form.setReceiptDate}
              description={form.description}
              onDescriptionChange={form.setDescription}
              descriptionSuggestions={form.descriptionSuggestions}
              receivedFrom={form.receivedFrom}
              onReceivedFromChange={form.setReceivedFrom}
              receivedFromSuggestions={form.receivedFromSuggestions}
              notes={form.notes}
              onNotesChange={form.setNotes}
              errors={form.errors}
              clearFieldError={form.clearFieldError}
              suggestionsLoading={form.suggestionsLoading}
              searchingField={form.searchingField}
              scheduleRemoteSearch={form.scheduleRemoteSearch}
              cancelPendingSearch={form.cancelPendingSearch}
              amountInputRef={amountInputRef}
              descriptionInputRef={descriptionInputRef}
              receivedFromInputRef={receivedFromInputRef}
              notesInputRef={notesInputRef}
            />
          </FormContext.Provider>
        )}
      </BottomSheetModal>

      <ErrorDialog
        visible={Boolean(form.errorDialogMessage)}
        title={form.errorKind === 'load' ? 'Failed to Load' : 'Save Failed'}
        message={form.errorDialogMessage ?? ''}
        onClose={form.dismissErrorDialog}
        onRetry={form.errorKind === 'load' ? () => void form.loadExistingReceipt() : form.handleSave}
      />
    </>
  );
}
