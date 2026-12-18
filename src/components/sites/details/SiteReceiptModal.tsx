import React, {
  ComponentRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Keyboard, TextInput, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';
import { appDialog } from '@/lib/appDialog';
import { parseSafeDate } from '@/lib/dateUtils';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  buildSitePaymentInput,
  toLocalYmd,
  validateSitePaymentForm,
  type SitePaymentFormState,
} from '@/lib/sitePaymentForm';
import { toast } from '@/lib/toast';
import { useExpenseSuggestions } from '@/hooks/useExpenseSuggestions';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { getExpenseById } from '@/services/expenses';
import { generateUUID, offlineQueue } from '@/services/offlineQueue';
import {
  assertEditableSiteAccountTarget,
  createSiteAccountEntry,
  updateSiteAccountEntry,
} from '@/services/siteAccounts';

import { AutocompleteField } from '@/components/ui/AutocompleteField';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { DateField } from '@/components/ui/DateField';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { FormField } from '@/components/ui/FormField';
import { FormContext, type FormContextValue } from '@/components/ui/KeyboardAwareForm';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { TextField } from '@/components/ui/TextField';
import { ExpenseFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';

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

function createDefaultSnapshot(siteId: string): SitePaymentFormState {
  return {
    siteId,
    entryKind: 'payment_in',
    date: toLocalYmd(new Date()),
    description: '',
    amount: '',
    partyName: '',
    notes: '',
  };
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
  const isEdit = mode === 'edit';
  const effectiveSiteId = (siteId ?? '').trim();
  const { isOffline } = useNetworkStatus();

  const [receiptDate, setReceiptDate] = useState<Date>(() => new Date());
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [receivedFrom, setReceivedFrom] = useState('');
  const [notes, setNotes] = useState('');

  const [initialSnapshot, setInitialSnapshot] = useState<SitePaymentFormState>(() =>
    createDefaultSnapshot(effectiveSiteId),
  );
  const [isLoadingInitial, setIsLoadingInitial] = useState(isEdit);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [errorDialogMessage, setErrorDialogMessage] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<'load' | 'save' | null>(null);

  const amountInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const descriptionInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const receivedFromInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const notesInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const savingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);

  const {
    loading: suggestionsLoading,
    searchingField,
    getSuggestions,
    scheduleRemoteSearch,
    cancelPendingSearch,
    recordSavedEntry,
  } = useExpenseSuggestions(effectiveSiteId);

  const descriptionSuggestions = useMemo(
    () => getSuggestions('description', description),
    [getSuggestions, description],
  );

  const receivedFromSuggestions = useMemo(
    () => getSuggestions('supplier', receivedFrom),
    [getSuggestions, receivedFrom],
  );

  const currentFormState: SitePaymentFormState = useMemo(
    () => ({
      siteId: effectiveSiteId,
      entryKind: 'payment_in',
      date: toLocalYmd(receiptDate),
      description,
      amount,
      partyName: receivedFrom,
      notes,
    }),
    [effectiveSiteId, receiptDate, description, amount, receivedFrom, notes],
  );

  const hasUnsavedChanges = useMemo(() => {
    if (isLoadingInitial || notFound) return false;
    return JSON.stringify(currentFormState) !== JSON.stringify(initialSnapshot);
  }, [currentFormState, initialSnapshot, isLoadingInitial, notFound]);

  const canSave = useMemo(
    () => validateSitePaymentForm(currentFormState).valid,
    [currentFormState],
  );

  const loadExistingReceipt = useCallback(async () => {
    if (!isEdit || !entryId) return;
    setIsLoadingInitial(true);
    setNotFound(false);
    setErrorDialogMessage(null);
    setErrorKind(null);
    try {
      const existing = await getExpenseById(entryId);
      if (!existing || existing.entry_kind !== 'payment_in') {
        setNotFound(true);
        return;
      }

      const parsedDate = parseSafeDate(existing.expense_date) ?? new Date();
      const loadedDateStr = toLocalYmd(parsedDate);
      const loadedAmount =
        existing.amount !== null && existing.amount !== undefined
          ? String(existing.amount)
          : '';
      const loadedParty = existing.vendor ?? '';
      const loadedNotes = existing.notes ?? '';

      setReceiptDate(parsedDate);
      setDescription(existing.title);
      setAmount(loadedAmount);
      setReceivedFrom(loadedParty);
      setNotes(loadedNotes);
      setErrors({});
      setInitialSnapshot({
        siteId: existing.site_id,
        entryKind: 'payment_in',
        date: loadedDateStr,
        description: existing.title,
        amount: loadedAmount,
        partyName: loadedParty,
        notes: loadedNotes,
      });
    } catch (err: unknown) {
      setErrorKind('load');
      setErrorDialogMessage(
        err instanceof Error ? err.message : 'Failed to load receipt details.',
      );
    } finally {
      setIsLoadingInitial(false);
    }
  }, [isEdit, entryId]);

  useEffect(() => {
    pendingCreateIdRef.current = null;
    if (!isEdit || !entryId) return;
    let active = true;
    getExpenseById(entryId)
      .then((existing) => {
        if (!active) return;
        if (!existing || existing.entry_kind !== 'payment_in') {
          setNotFound(true);
          return;
        }
        const parsedDate = parseSafeDate(existing.expense_date) ?? new Date();
        const loadedDateStr = toLocalYmd(parsedDate);
        const loadedAmount =
          existing.amount !== null && existing.amount !== undefined
            ? String(existing.amount)
            : '';
        const loadedParty = existing.vendor ?? '';
        const loadedNotes = existing.notes ?? '';

        setReceiptDate(parsedDate);
        setDescription(existing.title);
        setAmount(loadedAmount);
        setReceivedFrom(loadedParty);
        setNotes(loadedNotes);
        setErrors({});
        setInitialSnapshot({
          siteId: existing.site_id,
          entryKind: 'payment_in',
          date: loadedDateStr,
          description: existing.title,
          amount: loadedAmount,
          partyName: loadedParty,
          notes: loadedNotes,
        });
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorKind('load');
        setErrorDialogMessage(
          err instanceof Error ? err.message : 'Failed to load receipt details.',
        );
      })
      .finally(() => {
        if (active) setIsLoadingInitial(false);
      });
    return () => {
      active = false;
    };
  }, [isEdit, entryId]);

  const handleRequestClose = useCallback(() => {
    if (saving || savingRef.current) return;
    Keyboard.dismiss();
    if (!hasUnsavedChanges) {
      onClose();
      return;
    }
    appDialog.alert(
      'Discard Changes?',
      'You have unsaved receipt details. Discard them and close?',
      [
        { text: 'Keep Editing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            Keyboard.dismiss();
            onClose();
          },
        },
      ],
      'warning',
    );
  }, [saving, hasUnsavedChanges, onClose]);

  const handleSave = useCallback(async () => {
    if (savingRef.current) return;

    const validation = validateSitePaymentForm(currentFormState);
    if (!validation.valid || validation.computedAmount === null) {
      setErrors(validation.errors);
      return;
    }

    const payload = buildSitePaymentInput(currentFormState, validation.computedAmount);

    savingRef.current = true;
    setSaving(true);
    setErrors({});
    Keyboard.dismiss();

    try {
      let savedItem: UnifiedLedgerItem;
      if (isEdit && entryId) {
        await assertEditableSiteAccountTarget(entryId);
        savedItem = await updateSiteAccountEntry(entryId, payload);
        toast.success('Receipt Updated', `${payload.description} has been updated.`);
      } else {
        const clientId = pendingCreateIdRef.current ?? generateUUID();
        pendingCreateIdRef.current = clientId;
        savedItem = await createSiteAccountEntry({
          ...payload,
          id: clientId,
        });
        pendingCreateIdRef.current = null;
        const savedLocally =
          offlineQueue.consumeEnqueuedOffline(savedItem.sourceId) || isOffline;
        toast.success(
          savedLocally ? 'Saved Offline' : 'Receipt Added',
          savedLocally
            ? `${payload.description} queued and will sync when online.`
            : `${payload.description} recorded in Site Accounts.`,
        );
      }

      if (payload.siteId) {
        void recordSavedEntry({
          siteId: payload.siteId,
          description: payload.description,
          supplierName: payload.supplierName ?? null,
          date: payload.date,
        });
      }

      if (onSaved) {
        await onSaved(savedItem);
      }
      onClose();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to save receipt.';
      setErrorKind('save');
      setErrorDialogMessage(message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [
    currentFormState,
    isEdit,
    entryId,
    isOffline,
    recordSavedEntry,
    onSaved,
    onClose,
  ]);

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

  const hasOptionalValues = Boolean(
    receivedFrom.trim() ||
      notes.trim(),
  );

  const isSubmitDisabled = !canSave || saving;
  const showMutedDisabled = isSubmitDisabled && !saving;

  const footer =
    !isLoadingInitial && !notFound ? (
      <View className="flex-row gap-smd">
        <Button
          title="Cancel"
          variant="outline"
          onPress={handleRequestClose}
          disabled={saving}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
          className="flex-1"
        />
        <Button
          title={isEdit ? 'Save Changes' : 'Receive Money'}
          onPress={handleSave}
          loading={saving}
          disabled={isSubmitDisabled}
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
        title={isEdit ? 'Edit Received Money' : 'Receive Money'}
        titleIcon={
          <AppIcon
            name={isEdit ? 'edit' : 'cashIn'}
            size={IconSizes.md}
            tone="success"
          />
        }
        subtitle={siteName}
        onClose={handleRequestClose}
        closeAccessibilityLabel="Close receipt form"
        dismissible={!saving}
        confirmOnDismiss={hasUnsavedChanges}
        scrollable
        keyboardAware
        footer={footer}
        testID="site-receipt-modal"
      >
        {isLoadingInitial ? (
          <View className="py-md">
            <ExpenseFormSkeleton />
          </View>
        ) : notFound ? (
          <EmptyState
            title="Receipt Not Found"
            description="This owner receipt could not be found or has been removed."
            actionLabel="Close"
            onAction={onClose}
          />
        ) : (
          <FormContext.Provider value={formContextValue}>
            <View className="pt-xs">
              <FormField label="Amount (₹)" required error={errors.amount}>
                <TextField
                  ref={amountInputRef}
                  value={amount}
                  onChangeText={(val) => {
                    setAmount(val);
                    setErrors((prev) => ({ ...prev, amount: '' }));
                  }}
                  placeholder="e.g. 50000"
                  keyboardType="decimal-pad"
                  returnKeyType="next"
                  onSubmitEditing={() => descriptionInputRef.current?.focus()}
                  autoFocus={!isEdit}
                  editable={!saving}
                  error={errors.amount}
                  leftIcon={
                    <AppIcon
                      name="currency"
                      size={IconSizes.md}
                      tone={errors.amount ? 'error' : 'success'}
                    />
                  }
                  containerClassName={errors.amount ? undefined : 'bg-success-bg'}
                  className={amount.length > 0 ? 'font-semibold text-heading' : undefined}
                />
              </FormField>

              <FormField label="Date" required error={errors.date}>
                <DateField
                  value={receiptDate}
                  onChange={(d) => {
                    setReceiptDate(d);
                    setErrors((prev) => ({ ...prev, date: '' }));
                  }}
                  error={errors.date}
                  disabled={saving}
                />
              </FormField>

              <FormField label="Description" required error={errors.description}>
                <AutocompleteField
                  ref={descriptionInputRef}
                  value={description}
                  onChangeText={(val) => {
                    setDescription(val);
                    setErrors((prev) => ({ ...prev, description: '' }));
                    scheduleRemoteSearch('description', val);
                  }}
                  placeholder="e.g. Owner Payment, Stage 1 Installment"
                  suggestions={descriptionSuggestions}
                  loadingSuggestions={suggestionsLoading || searchingField === 'description'}
                  isOffline={isOffline}
                  onSelectSuggestion={(selected) => {
                    setDescription(selected);
                    setErrors((prev) => ({ ...prev, description: '' }));
                  }}
                  onDismissSuggestions={cancelPendingSearch}
                  editable={!saving}
                  error={errors.description}
                />
              </FormField>

              <OptionalDetails
                title="Optional Receipt Details"
                initiallyOpen={isEdit && hasOptionalValues}
              >
                <FormField label="Received From" error={errors.partyName}>
                  <AutocompleteField
                    ref={receivedFromInputRef}
                    value={receivedFrom}
                    onChangeText={(val) => {
                      setReceivedFrom(val);
                      scheduleRemoteSearch('supplier', val);
                    }}
                    placeholder="e.g. Client / Owner Name"
                    suggestions={receivedFromSuggestions}
                    loadingSuggestions={suggestionsLoading || searchingField === 'supplier'}
                    isOffline={isOffline}
                    onSelectSuggestion={(selected) => setReceivedFrom(selected)}
                    onDismissSuggestions={cancelPendingSearch}
                    leftIcon={<AppIcon name="party" size={IconSizes.md} tone="secondary" />}
                    editable={!saving}
                  />
                </FormField>

                <FormField label="Notes" className="mb-0">
                  <TextField
                    ref={notesInputRef}
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="Reference number or remarks..."
                    multiline
                    numberOfLines={3}
                    editable={!saving}
                  />
                </FormField>
              </OptionalDetails>
            </View>
          </FormContext.Provider>
        )}
      </BottomSheetModal>

      <ErrorDialog
        visible={Boolean(errorDialogMessage)}
        title={errorKind === 'load' ? 'Failed to Load' : 'Save Failed'}
        message={errorDialogMessage ?? ''}
        onClose={() => setErrorDialogMessage(null)}
        onRetry={errorKind === 'load' ? loadExistingReceipt : handleSave}
      />
    </>
  );
}
