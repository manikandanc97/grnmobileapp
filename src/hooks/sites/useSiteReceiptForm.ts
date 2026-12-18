import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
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

interface UseSiteReceiptFormParams {
  mode: 'create' | 'edit';
  siteId?: string;
  entryId?: string;
  onClose: () => void;
  onSaved?: (item: UnifiedLedgerItem) => void | Promise<void>;
}

export function useSiteReceiptForm({
  mode,
  siteId,
  entryId,
  onClose,
  onSaved,
}: UseSiteReceiptFormParams) {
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

  const savingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);

  const suggestions = useExpenseSuggestions(effectiveSiteId);
  const descriptionSuggestions = useMemo(
    () => suggestions.getSuggestions('description', description),
    [suggestions, description],
  );
  const receivedFromSuggestions = useMemo(
    () => suggestions.getSuggestions('supplier', receivedFrom),
    [suggestions, receivedFrom],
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

  const loadExistingReceipt = useCallback(
    async (isCancelled?: () => boolean) => {
      if (!isEdit || !entryId) return;
      setIsLoadingInitial(true);
      setNotFound(false);
      setErrorDialogMessage(null);
      setErrorKind(null);
      try {
        const existing = await getExpenseById(entryId);
        if (isCancelled?.()) return;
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
        if (isCancelled?.()) return;
        setErrorKind('load');
        setErrorDialogMessage(
          err instanceof Error ? err.message : 'Failed to load receipt details.',
        );
      } finally {
        if (!isCancelled?.()) setIsLoadingInitial(false);
      }
    },
    [isEdit, entryId],
  );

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

  const clearFieldError = useCallback((field: string) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: '' } : prev));
  }, []);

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
        void suggestions.recordSavedEntry({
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
      const message = err instanceof Error ? err.message : 'Unable to save receipt.';
      setErrorKind('save');
      setErrorDialogMessage(message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [currentFormState, isEdit, entryId, isOffline, suggestions, onSaved, onClose]);

  return {
    isEdit,
    isOffline,
    receiptDate,
    setReceiptDate,
    description,
    setDescription,
    amount,
    setAmount,
    receivedFrom,
    setReceivedFrom,
    notes,
    setNotes,
    isLoadingInitial,
    notFound,
    saving,
    errors,
    clearFieldError,
    errorDialogMessage,
    errorKind,
    dismissErrorDialog: () => setErrorDialogMessage(null),
    hasUnsavedChanges,
    hasOptionalValues: Boolean(receivedFrom.trim() || notes.trim()),
    isSubmitDisabled: !canSave || saving,
    suggestionsLoading: suggestions.loading,
    searchingField: suggestions.searchingField,
    descriptionSuggestions,
    receivedFromSuggestions,
    scheduleRemoteSearch: suggestions.scheduleRemoteSearch,
    cancelPendingSearch: suggestions.cancelPendingSearch,
    loadExistingReceipt,
    handleRequestClose,
    handleSave,
  };
}
