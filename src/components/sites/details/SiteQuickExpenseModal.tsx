import React, { ComponentRef, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes, Spacing } from '@/constants/theme';
import { useBottomSheetKeyboardForm } from '@/hooks/useBottomSheetKeyboardForm';
import { useSiteQuickExpenseForm } from '@/hooks/sites/useSiteQuickExpenseForm';
import { cn } from '@/lib/utils';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  BottomSheetModal,
  BottomSheetScrollView,
} from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { FormContext } from '@/components/ui/KeyboardAwareForm';
import { ExpenseFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { SiteQuickExpenseFields } from '@/components/sites/details/SiteQuickExpenseFields';

export interface SiteQuickExpenseModalProps {
  visible: boolean;
  mode: 'create' | 'edit';
  siteId?: string;
  siteName: string;
  entryId?: string;
  onClose: () => void;
  onSaved?: (item: UnifiedLedgerItem) => void | Promise<void>;
}

export function SiteQuickExpenseModal(props: SiteQuickExpenseModalProps) {
  if (!props.visible) return null;
  return <SiteQuickExpenseModalContent {...props} />;
}

function SiteQuickExpenseModalContent({
  visible,
  mode,
  siteId,
  siteName,
  entryId,
  onClose,
  onSaved,
}: SiteQuickExpenseModalProps) {
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  const amountInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const quantityInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const unitInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const rateInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const supplierInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const {
    scrollContainerRef,
    scrollViewRef,
    scrollYRef,
    formContextValue,
  } = useBottomSheetKeyboardForm(setIsKeyboardVisible);

  const form = useSiteQuickExpenseForm({
    visible,
    mode,
    siteId,
    entryId,
    onClose,
    onSaved,
  });

  const showMutedDisabled = form.isSubmitDisabled && !form.saving;

  const footer =
    !form.isLoadingInitial && !(form.isEdit && form.notFound) ? (
      <View className="flex-row gap-smd">
        <Button
          title="Cancel"
          variant="outline"
          onPress={form.handleCancel}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
          className="flex-1"
          disabled={form.saving}
        />
        <Button
          title={form.saving ? 'Saving...' : form.isEdit ? 'Save Changes' : 'Save Expense'}
          icon={
            <AppIcon
              name="save"
              size={IconSizes.sm}
              tone={showMutedDisabled ? 'muted' : 'onPrimary'}
            />
          }
          onPress={form.handleSave}
          className={cn(
            'flex-1',
            showMutedDisabled && 'bg-surface-muted border border-border opacity-100',
          )}
          textClassName={showMutedDisabled ? 'text-muted' : undefined}
          loading={form.saving}
          disabled={form.isSubmitDisabled}
        />
      </View>
    ) : undefined;

  return (
    <BottomSheetModal
      visible={visible}
      title={form.isEdit ? 'Edit Expense' : 'Add Expense'}
      titleIcon={
        <AppIcon
          name={form.isEdit ? 'edit' : form.isLabourAdvance ? 'advance' : 'expense'}
          size={IconSizes.md}
          tone="brand"
        />
      }
      subtitle={siteName || 'Selected Site'}
      onClose={form.handleCancel}
      closeAccessibilityLabel="Close expense modal"
      dismissible={!form.saving}
      dismissOnBackdropPress={!form.saving}
      confirmOnDismiss={form.hasUnsavedChanges}
      footer={footer}
      maxHeight="90%"
    >
      {form.isLoadingInitial ? (
        <View className="my-md">
          <ExpenseFormSkeleton />
        </View>
      ) : form.isEdit && form.notFound ? (
        <View className="my-md">
          <EmptyState
            title="Expense not found"
            description="It may have been deleted or belongs to a removed site."
            actionLabel="Close"
            onAction={onClose}
          />
        </View>
      ) : (
        <FormContext.Provider value={formContextValue}>
          <View ref={scrollContainerRef} className="shrink" collapsable={false}>
            <BottomSheetScrollView
              ref={scrollViewRef}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="none"
              nestedScrollEnabled
              onScroll={(e) => {
                scrollYRef.current = e.nativeEvent.contentOffset.y;
              }}
              className="flex-initial pt-xs"
              contentContainerStyle={{
                gap: Spacing.smd,
                paddingBottom: isKeyboardVisible ? Spacing.xl : Spacing.sm,
              }}
            >
              <SiteQuickExpenseFields
                isLabourAdvance={form.isLabourAdvance}
                isOffline={form.isOffline}
                saving={form.saving}
                entryKind={form.entryKind}
                onEntryKindChange={form.handleEntryKindChange}
                workGroup={form.workGroup}
                onWorkGroupChange={form.setWorkGroup}
                workGroupOptions={form.workGroupOptions}
                expenseDate={form.expenseDate}
                onDateChange={form.setExpenseDate}
                description={form.description}
                onDescriptionChange={form.setDescription}
                descriptionSuggestions={form.descriptionSuggestions}
                unitRateSuggestion={form.unitRateSuggestion}
                onApplyUnitRateSuggestion={form.applyUnitRateSuggestion}
                entryMode={form.entryMode}
                onModeChange={form.handleModeChange}
                directAmount={form.directAmount}
                onDirectAmountChange={form.setDirectAmount}
                quantity={form.quantity}
                onQuantityChange={form.setQuantity}
                unit={form.unit}
                onUnitChange={form.setUnit}
                rate={form.rate}
                onRateChange={form.setRate}
                computedAmount={form.computedAmount}
                formulaPreview={form.formulaPreview}
                supplierName={form.supplierName}
                onSupplierNameChange={form.setSupplierName}
                supplierSuggestions={form.supplierSuggestions}
                notes={form.notes}
                onNotesChange={form.setNotes}
                errors={form.errors}
                clearFieldError={form.clearFieldError}
                suggestionsLoading={form.suggestionsLoading}
                searchingField={form.searchingField}
                scheduleRemoteSearch={form.scheduleRemoteSearch}
                cancelPendingSearch={form.cancelPendingSearch}
                amountInputRef={amountInputRef}
                quantityInputRef={quantityInputRef}
                unitInputRef={unitInputRef}
                rateInputRef={rateInputRef}
                supplierInputRef={supplierInputRef}
              />
            </BottomSheetScrollView>
          </View>
        </FormContext.Provider>
      )}

      <ErrorDialog
        visible={Boolean(form.errorDialogMessage)}
        message={form.errorDialogMessage || 'Something went wrong.'}
        onClose={form.dismissErrorDialog}
        onRetry={form.errorKind === 'save' ? form.handleSave : undefined}
      />
    </BottomSheetModal>
  );
}
