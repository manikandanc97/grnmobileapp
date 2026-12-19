import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { appDialog } from '@/lib/appDialog';
import { parseSafeDate } from '@/lib/dateUtils';
import { normalizeFormText, normalizeNumericInput } from '@/lib/formDirtyState';
import { LABOR_TRADES, type CustomWorkPreset } from '@/lib/laborShifts';
import {
  buildQuickExpenseInput,
  getQuickExpenseFormulaPreview,
  resolveQuickExpenseAmount,
  toLocalYmd,
  validateQuickExpenseForm,
  type QuickExpenseEntryKind,
  type QuickExpenseFormState,
} from '@/lib/quickExpenseForm';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { extractWorkGroupFromNotes } from '@/lib/sitePaymentForm';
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
import { getSiteCustomWorks } from '@/services/siteLabor';
import type { ExpenseEntryMode } from '@/types/database';
import type { SelectOption } from '@/components/ui/SelectField';

function createDefaultSnapshot(siteId: string): QuickExpenseFormState {
  return {
    siteId,
    entryKind: 'expense',
    workGroup: 'general',
    date: toLocalYmd(new Date()),
    description: '',
    entryMode: 'lump_sum',
    directAmount: '',
    quantity: '',
    unit: '',
    rate: '',
    supplierName: '',
    notes: '',
  };
}

interface UseSiteQuickExpenseFormParams {
  visible: boolean;
  mode: 'create' | 'edit';
  siteId?: string;
  entryId?: string;
  onClose: () => void;
  onSaved?: (item: UnifiedLedgerItem) => void | Promise<void>;
}

export function useSiteQuickExpenseForm({
  visible,
  mode,
  siteId,
  entryId,
  onClose,
  onSaved,
}: UseSiteQuickExpenseFormParams) {
  const isEdit = mode === 'edit';
  const effectiveSiteId = (siteId ?? '').trim();
  const { isOffline } = useNetworkStatus();

  const [entryKind, setEntryKind] = useState<QuickExpenseEntryKind>('expense');
  const [workGroup, setWorkGroup] = useState<string>('general');
  const [customWorkPresets, setCustomWorkPresets] = useState<CustomWorkPreset[]>([]);
  const [expenseDate, setExpenseDate] = useState<Date>(() => new Date());
  const [description, setDescription] = useState('');
  const [entryMode, setEntryMode] = useState<ExpenseEntryMode>('lump_sum');
  const [directAmount, setDirectAmount] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('');
  const [rate, setRate] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [notes, setNotes] = useState('');

  const [initialSnapshot, setInitialSnapshot] = useState<QuickExpenseFormState | null>(() =>
    isEdit ? null : createDefaultSnapshot(effectiveSiteId),
  );
  const [isLoadingInitial, setIsLoadingInitial] = useState(() => isEdit && Boolean(entryId));
  const [notFound, setNotFound] = useState(() => isEdit && !entryId);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [errorDialogMessage, setErrorDialogMessage] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<'load' | 'save' | null>(null);

  const savingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);
  const submittedCreateRef = useRef(false);
  const loadedRawEntryKindRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!visible || !effectiveSiteId) return;
    void getSiteCustomWorks(effectiveSiteId)
      .then((works) => {
        if (!cancelled) setCustomWorkPresets(works);
      })
      .catch(() => {
        if (!cancelled) setCustomWorkPresets([]);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, effectiveSiteId]);

  useEffect(() => {
    if (!isEdit || !entryId) return;
    let isMounted = true;

    (async () => {
      try {
        setIsLoadingInitial(true);
        setNotFound(false);
        setInitialSnapshot(null);
        const targetId = assertEditableSiteAccountTarget(entryId);
        const data = await getExpenseById(targetId);
        if (!isMounted) return;
        if (!data) {
          setNotFound(true);
          return;
        }
        if (data.entry_kind === 'payment_in' || data.entry_kind === 'payment_out') {
          setErrorKind('load');
          setErrorDialogMessage('Payment entries cannot be edited in the expense form.');
          setNotFound(true);
          return;
        }
        if (data.entry_kind === 'labour_settlement') {
          setErrorKind('load');
          setErrorDialogMessage('Weekly salary settlement records are protected and cannot be edited.');
          setNotFound(true);
          return;
        }
        loadedRawEntryKindRef.current = data.entry_kind ?? null;

        const loadedKind: QuickExpenseEntryKind =
          data.entry_kind === 'labour_advance' ? 'labour_advance' : 'expense';
        const loadedMode: ExpenseEntryMode =
          loadedKind === 'labour_advance'
            ? 'lump_sum'
            : data.entry_mode === 'quantity_rate'
              ? 'quantity_rate'
              : 'lump_sum';
        const parsedDate = data.expense_date ? parseSafeDate(data.expense_date) : null;
        const resolvedDate = parsedDate ?? new Date();
        const loadedDirectAmount =
          loadedMode === 'lump_sum' && data.amount != null ? String(data.amount) : '';
        const loadedQuantity =
          loadedMode === 'quantity_rate' && data.quantity != null ? String(data.quantity) : '';
        const loadedUnit = loadedMode === 'quantity_rate' ? (data.unit ?? '') : '';
        const loadedRate =
          loadedMode === 'quantity_rate' && data.rate != null ? String(data.rate) : '';
        const loadedSupplier = data.vendor ?? '';
        const { workGroup: loadedWorkGroup, cleanNotes: loadedNotes } =
          loadedKind === 'labour_advance'
            ? extractWorkGroupFromNotes(data.notes)
            : { workGroup: 'general', cleanNotes: data.notes ?? '' };

        setEntryKind(loadedKind);
        setWorkGroup(loadedWorkGroup);
        setExpenseDate(resolvedDate);
        setDescription(data.title ?? '');
        setEntryMode(loadedMode);
        setDirectAmount(loadedDirectAmount);
        setQuantity(loadedQuantity);
        setUnit(loadedUnit);
        setRate(loadedRate);
        setSupplierName(loadedSupplier);
        setNotes(loadedNotes);

        setInitialSnapshot({
          siteId: data.site_id,
          entryKind: loadedKind,
          workGroup: loadedWorkGroup,
          date: toLocalYmd(resolvedDate),
          description: normalizeFormText(data.title),
          entryMode: loadedMode,
          directAmount: normalizeNumericInput(loadedDirectAmount),
          quantity: normalizeNumericInput(loadedQuantity),
          unit: normalizeFormText(loadedUnit),
          rate: normalizeNumericInput(loadedRate),
          supplierName: normalizeFormText(loadedSupplier),
          notes: normalizeFormText(loadedNotes),
        });
      } catch (err) {
        if (!isMounted) return;
        setErrorKind('load');
        setErrorDialogMessage(
          err instanceof Error ? err.message : 'Failed to load expense details.',
        );
      } finally {
        if (isMounted) setIsLoadingInitial(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [isEdit, entryId]);

  const isLabourAdvance = entryKind === 'labour_advance';

  const workGroupOptions: SelectOption[] = useMemo(
    () => [
      { label: 'General (Auto-match / All Trades)', value: 'general' },
      ...LABOR_TRADES.map((t) => ({ label: t.label, value: t.key })),
      ...(effectiveSiteId ? customWorkPresets.map((cw) => ({ label: cw.name, value: cw.key })) : []),
    ],
    [effectiveSiteId, customWorkPresets],
  );

  const suggestions = useExpenseSuggestions(effectiveSiteId);
  const descriptionSuggestions = useMemo(
    () => suggestions.getSuggestions('description', description),
    [suggestions, description],
  );
  const supplierSuggestions = useMemo(
    () => suggestions.getSuggestions('supplier', supplierName),
    [suggestions, supplierName],
  );

  const currentFormState: QuickExpenseFormState = useMemo(
    () => ({
      siteId: effectiveSiteId,
      entryKind,
      workGroup,
      date: toLocalYmd(expenseDate),
      description,
      entryMode: isLabourAdvance ? 'lump_sum' : entryMode,
      directAmount,
      quantity,
      unit,
      rate,
      supplierName,
      notes,
    }),
    [
      effectiveSiteId,
      entryKind,
      workGroup,
      expenseDate,
      description,
      isLabourAdvance,
      entryMode,
      directAmount,
      quantity,
      unit,
      rate,
      supplierName,
      notes,
    ],
  );

  const computedAmount = useMemo(
    () => resolveQuickExpenseAmount(currentFormState),
    [currentFormState],
  );
  const formulaPreview = useMemo(
    () => getQuickExpenseFormulaPreview(currentFormState),
    [currentFormState],
  );
  const rawUnitRateSuggestion = useMemo(() => {
    if (isLabourAdvance || entryMode !== 'quantity_rate') return null;
    return suggestions.getExactUnitRateSuggestion(description);
  }, [isLabourAdvance, entryMode, suggestions, description]);

  const unitRateSuggestion = useMemo(() => {
    if (!rawUnitRateSuggestion) return null;
    const sameUnit =
      !rawUnitRateSuggestion.unit ||
      normalizeFormText(unit).toLowerCase() === rawUnitRateSuggestion.unit.toLowerCase();
    const sameRate =
      rawUnitRateSuggestion.rate === undefined ||
      normalizeNumericInput(rate) === normalizeNumericInput(rawUnitRateSuggestion.rate);
    if (sameUnit && sameRate) return null;
    return rawUnitRateSuggestion;
  }, [rawUnitRateSuggestion, unit, rate]);

  const applyUnitRateSuggestion = useCallback(() => {
    if (!rawUnitRateSuggestion) return;
    if (rawUnitRateSuggestion.unit) {
      setUnit(rawUnitRateSuggestion.unit);
      setErrors((prev) => {
        if (!prev.unit) return prev;
        const next = { ...prev };
        delete next.unit;
        return next;
      });
    }
    if (rawUnitRateSuggestion.rate !== undefined) {
      setRate(String(rawUnitRateSuggestion.rate));
      setErrors((prev) => {
        if (!prev.rate) return prev;
        const next = { ...prev };
        delete next.rate;
        return next;
      });
    }
  }, [rawUnitRateSuggestion]);

  const isFormValid = useMemo(
    () => validateQuickExpenseForm(currentFormState).valid,
    [currentFormState],
  );

  const hasChangesFromSnapshot = useMemo(() => {
    if (!initialSnapshot) return false;
    return (
      currentFormState.date !== initialSnapshot.date ||
      currentFormState.entryKind !== initialSnapshot.entryKind ||
      (currentFormState.workGroup ?? 'general') !== (initialSnapshot.workGroup ?? 'general') ||
      normalizeFormText(currentFormState.description) !== normalizeFormText(initialSnapshot.description) ||
      currentFormState.entryMode !== initialSnapshot.entryMode ||
      normalizeNumericInput(currentFormState.directAmount) !== normalizeNumericInput(initialSnapshot.directAmount) ||
      normalizeNumericInput(currentFormState.quantity) !== normalizeNumericInput(initialSnapshot.quantity) ||
      normalizeFormText(currentFormState.unit) !== normalizeFormText(initialSnapshot.unit) ||
      normalizeNumericInput(currentFormState.rate) !== normalizeNumericInput(initialSnapshot.rate) ||
      normalizeFormText(currentFormState.supplierName) !== normalizeFormText(initialSnapshot.supplierName) ||
      normalizeFormText(currentFormState.notes) !== normalizeFormText(initialSnapshot.notes)
    );
  }, [initialSnapshot, currentFormState]);

  const hasChanges = isEdit ? hasChangesFromSnapshot : true;
  const hasUnsavedChanges = isEdit
    ? hasChangesFromSnapshot
    : hasChangesFromSnapshot ||
      Boolean(
        description.trim() ||
          directAmount.trim() ||
          quantity.trim() ||
          unit.trim() ||
          rate.trim() ||
          supplierName.trim() ||
          notes.trim(),
      );

  const handleEntryKindChange = useCallback((nextKind: QuickExpenseEntryKind) => {
    setEntryKind(nextKind);
    if (nextKind === 'labour_advance') {
      setEntryMode('lump_sum');
      setErrors((prev) => ({
        ...prev,
        quantity: '',
        unit: '',
        rate: '',
        amount: '',
        form: '',
      }));
    } else {
      setErrors((prev) => ({ ...prev, directAmount: '', form: '' }));
    }
  }, []);

  const handleModeChange = useCallback((nextMode: ExpenseEntryMode) => {
    setEntryMode(nextMode);
    setErrors((prev) => ({
      ...prev,
      directAmount: '',
      quantity: '',
      unit: '',
      rate: '',
      amount: '',
      form: '',
    }));
  }, []);

  const clearFieldError = useCallback((field: string) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: '' } : prev));
  }, []);

  const handleCancel = useCallback(() => {
    if (savingRef.current || saving) return;
    if (!hasUnsavedChanges) {
      Keyboard.dismiss();
      onClose();
      return;
    }

    appDialog.alert(
      'Discard Changes?',
      'You have unsaved expense changes. Are you sure you want to leave?',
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
    if (savingRef.current || saving || (!isEdit && submittedCreateRef.current)) return;
    if (isEdit && !hasChanges) return;

    const validation = validateQuickExpenseForm(currentFormState);
    if (!validation.valid || validation.computedAmount === null) {
      setErrors(validation.errors);
      return;
    }

    savingRef.current = true;
    setSaving(true);

    try {
      const payload = buildQuickExpenseInput(currentFormState, validation.computedAmount);
      let result: UnifiedLedgerItem;

      if (isEdit) {
        if (!entryId) {
          throw new Error('Expense ID is missing for update.');
        }
        const preservedKind =
          payload.entryKind === 'expense' && loadedRawEntryKindRef.current === 'material_purchase'
            ? 'material_purchase'
            : payload.entryKind;
        result = await updateSiteAccountEntry(entryId, {
          ...payload,
          entryKind: preservedKind,
        });
      } else {
        if (!pendingCreateIdRef.current) {
          pendingCreateIdRef.current = generateUUID();
        }
        result = await createSiteAccountEntry({
          ...payload,
          id: pendingCreateIdRef.current,
        });
        submittedCreateRef.current = true;
      }

      Keyboard.dismiss();
      void suggestions.recordSavedEntry({
        siteId: payload.siteId,
        description: payload.description,
        supplierName: payload.supplierName,
        date: payload.date,
        unit: payload.entryMode === 'quantity_rate' ? payload.unit : undefined,
        rate: payload.entryMode === 'quantity_rate' ? payload.rate : undefined,
      });

      const savedLocally = offlineQueue.consumeEnqueuedOffline(result.sourceId) || isOffline;
      toast.success(
        savedLocally ? 'Saved locally' : isEdit ? 'Changes Saved' : 'Expense Saved',
        savedLocally
          ? `"${payload.description || 'Expense'}" saved offline and will sync automatically.`
          : isEdit
            ? `"${payload.description || 'Expense'}" updated.`
            : `"${payload.description || 'Expense'}" recorded.`,
      );

      savingRef.current = false;
      setSaving(false);
      if (isEdit) {
        setInitialSnapshot({
          siteId: currentFormState.siteId,
          entryKind: currentFormState.entryKind,
          workGroup: currentFormState.workGroup,
          date: currentFormState.date,
          description: normalizeFormText(currentFormState.description),
          entryMode: currentFormState.entryMode,
          directAmount: normalizeNumericInput(currentFormState.directAmount),
          quantity: normalizeNumericInput(currentFormState.quantity),
          unit: normalizeFormText(currentFormState.unit),
          rate: normalizeNumericInput(currentFormState.rate),
          supplierName: normalizeFormText(currentFormState.supplierName),
          notes: normalizeFormText(currentFormState.notes),
        });
      }
      onClose();
      await onSaved?.(result);
    } catch (err) {
      savingRef.current = false;
      setSaving(false);
      setErrorKind('save');
      setErrorDialogMessage(
        err instanceof Error
          ? err.message
          : isEdit
            ? 'Failed to update expense.'
            : 'Failed to save expense.',
      );
    }
  }, [saving, isEdit, hasChanges, currentFormState, entryId, isOffline, onClose, onSaved, suggestions]);

  const isSubmitDisabled =
    !isFormValid ||
    !hasChanges ||
    saving ||
    isLoadingInitial ||
    (isEdit && notFound);

  return {
    isEdit,
    isOffline,
    isLabourAdvance,
    entryKind,
    workGroup,
    setWorkGroup,
    workGroupOptions,
    expenseDate,
    setExpenseDate,
    description,
    setDescription,
    entryMode,
    directAmount,
    setDirectAmount,
    quantity,
    setQuantity,
    unit,
    setUnit,
    rate,
    setRate,
    supplierName,
    setSupplierName,
    notes,
    setNotes,
    isLoadingInitial,
    notFound,
    saving,
    errors,
    clearFieldError,
    errorDialogMessage,
    errorKind,
    dismissErrorDialog: () => {
      setErrorDialogMessage(null);
      setErrorKind(null);
    },
    computedAmount,
    formulaPreview,
    hasUnsavedChanges,
    isSubmitDisabled,
    suggestionsLoading: suggestions.loading,
    searchingField: suggestions.searchingField,
    descriptionSuggestions,
    supplierSuggestions,
    unitRateSuggestion,
    applyUnitRateSuggestion,
    scheduleRemoteSearch: suggestions.scheduleRemoteSearch,
    cancelPendingSearch: suggestions.cancelPendingSearch,
    handleEntryKindChange,
    handleModeChange,
    handleCancel,
    handleSave,
  };
}
