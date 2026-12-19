import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { router, useNavigation, usePathname } from 'expo-router';
import { safeGoBack, type StackNavigationLike } from '@/lib/navigationHistory';
import { useSites } from '@/hooks/useSites';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { generateUUID, offlineQueue } from '@/services/offlineQueue';
import {
  createExpense,
  updateExpense,
  getExpenseById,
  ExpenseWithSite,
  ExpenseInsert,
  ExpenseUpdate,
} from '@/services/expenses';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import {
  ExpenseCategory,
  PaymentStatus,
  normalizeExpenseCategory,
} from '@/lib/constants/expenses';
import { parseSafeDate } from '@/lib/dateUtils';
import { normalizeFormText, normalizeNumericInput } from '@/lib/formDirtyState';
import type { SelectOption } from '@/components/ui/SelectField';

function formatYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface UseExpenseFormParams {
  mode: 'create' | 'edit';
  expenseId?: string;
  initialData?: Partial<ExpenseInsert>;
  onSuccess?: (expense: ExpenseWithSite) => void;
}

export function useExpenseForm({
  mode,
  expenseId,
  initialData,
  onSuccess,
}: UseExpenseFormParams) {
  const isEdit = mode === 'edit';
  const pathname = usePathname();
  const navigation = useNavigation();
  const { isOffline } = useNetworkStatus();
  const { rawSites, loading: sitesLoading } = useSites();

  const [title, setTitle] = useState(initialData?.title ?? '');
  const [amount, setAmount] = useState(
    initialData?.amount !== undefined ? String(initialData.amount) : '',
  );
  const [category, setCategory] = useState<ExpenseCategory>(() =>
    normalizeExpenseCategory(initialData?.category),
  );
  const [siteId, setSiteId] = useState<string>(initialData?.site_id ?? '');
  const [vendor, setVendor] = useState(initialData?.vendor ?? '');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(
    (initialData?.payment_status as PaymentStatus) ?? 'Paid',
  );
  const [reference, setReference] = useState(initialData?.reference ?? '');
  const [expenseDate, setExpenseDate] = useState<Date>(() => {
    if (initialData?.expense_date) {
      const parsed = parseSafeDate(initialData.expense_date);
      if (parsed) return parsed;
    }
    return new Date();
  });
  const [notes, setNotes] = useState(initialData?.notes ?? '');

  const [initialSnapshot, setInitialSnapshot] = useState(() => {
    if (!isEdit || !initialData) return null;
    const initDate = initialData.expense_date
      ? parseSafeDate(initialData.expense_date) ?? new Date()
      : new Date();
    return {
      title: normalizeFormText(initialData.title),
      amount:
        initialData.amount !== undefined
          ? normalizeNumericInput(initialData.amount)
          : '',
      category: normalizeExpenseCategory(initialData.category),
      siteId: initialData.site_id ?? '',
      vendor: normalizeFormText(initialData.vendor),
      paymentStatus: (initialData.payment_status as PaymentStatus) ?? 'Paid',
      reference: normalizeFormText(initialData.reference),
      expenseDate: formatYmd(initDate),
      notes: normalizeFormText(initialData.notes),
    };
  });

  const [isLoadingInitial, setIsLoadingInitial] = useState(isEdit && !initialData);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [errorDialogMessage, setErrorDialogMessage] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<'load' | 'save' | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [savedLocally, setSavedLocally] = useState(false);
  const [savedExpenseTitle, setSavedExpenseTitle] = useState('');

  const savingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);
  const submittedCreateRef = useRef(false);

  useEffect(() => {
    if (initialData?.site_id) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSiteId(initialData.site_id);
    }
  }, [initialData?.site_id]);

  const effectiveSiteId = isEdit ? siteId : (initialData?.site_id || '');

  useEffect(() => {
    if (!isEdit || !expenseId || initialData) return;
    let isMounted = true;
    (async () => {
      try {
        setIsLoadingInitial(true);
        setNotFound(false);
        const data = await getExpenseById(expenseId);
        if (!isMounted) return;
        if (!data) {
          setNotFound(true);
          return;
        }
        const loadedAmount = String(data.amount);
        const loadedCategory = data.category as ExpenseCategory;
        const loadedVendor = data.vendor ?? '';
        const loadedPaymentStatus = data.payment_status as PaymentStatus;
        const loadedReference = data.reference ?? '';
        const loadedNotes = data.notes ?? '';
        const parsedDate = data.expense_date ? parseSafeDate(data.expense_date) : null;
        setTitle(data.title);
        setAmount(loadedAmount);
        setCategory(loadedCategory);
        setSiteId(data.site_id);
        setVendor(loadedVendor);
        setPaymentStatus(loadedPaymentStatus);
        setReference(loadedReference);
        if (parsedDate) setExpenseDate(parsedDate);
        setNotes(loadedNotes);
        setInitialSnapshot({
          title: normalizeFormText(data.title),
          amount: normalizeNumericInput(loadedAmount),
          category: loadedCategory,
          siteId: data.site_id,
          vendor: normalizeFormText(loadedVendor),
          paymentStatus: loadedPaymentStatus,
          reference: normalizeFormText(loadedReference),
          expenseDate: formatYmd(parsedDate ?? new Date()),
          notes: normalizeFormText(loadedNotes),
        });
      } catch (err) {
        console.error('[ExpenseForm] Load error:', err);
        if (isMounted) {
          setErrorKind('load');
          setErrorDialogMessage('Failed to load expense details.');
        }
      } finally {
        if (isMounted) setIsLoadingInitial(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [isEdit, expenseId, initialData]);

  const siteOptions: SelectOption[] = useMemo(
    () =>
      rawSites
        .filter((s) => (isEdit ? s.status !== 'Completed' || s.id === effectiveSiteId : s.status !== 'Completed'))
        .map((s) => ({ label: s.name, value: s.id, sublabel: s.location })),
    [rawSites, isEdit, effectiveSiteId],
  );

  const validate = useCallback(() => {
    const newErrors: Record<string, string> = {};
    if (!title.trim()) newErrors.title = 'Expense Title is required';
    if (!amount.trim() || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      newErrors.amount = 'Valid amount is required';
    }
    if (!effectiveSiteId) newErrors.site = 'Site selection is required';

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [title, amount, effectiveSiteId]);

  const isFormValid =
    title.trim().length > 0 &&
    amount.trim().length > 0 &&
    Boolean(effectiveSiteId) &&
    Number.isFinite(Number(amount)) &&
    Number(amount) > 0;

  const hasChanges = useMemo(() => {
    if (!isEdit) return true;
    if (!initialSnapshot) return false;
    return (
      normalizeFormText(title) !== initialSnapshot.title ||
      normalizeNumericInput(amount) !== initialSnapshot.amount ||
      category !== initialSnapshot.category ||
      effectiveSiteId !== initialSnapshot.siteId ||
      normalizeFormText(vendor) !== initialSnapshot.vendor ||
      paymentStatus !== initialSnapshot.paymentStatus ||
      normalizeFormText(reference) !== initialSnapshot.reference ||
      formatYmd(expenseDate) !== initialSnapshot.expenseDate ||
      normalizeFormText(notes) !== initialSnapshot.notes
    );
  }, [
    isEdit,
    initialSnapshot,
    title,
    amount,
    category,
    effectiveSiteId,
    vendor,
    paymentStatus,
    reference,
    expenseDate,
    notes,
  ]);

  const handleSave = useCallback(async () => {
    if (savingRef.current || saving || (!isEdit && submittedCreateRef.current)) return;
    if (isEdit && !hasChanges) return;
    if (!validate()) return;

    savingRef.current = true;
    setSaving(true);
    const expenseTitle = title.trim();
    const dateStr = formatYmd(expenseDate);

    try {
      let result: ExpenseWithSite;
      if (isEdit) {
        if (!expenseId) {
          throw new Error('Expense ID is missing for update operation.');
        }
        const updatePayload: Partial<ExpenseUpdate> = {
          site_id: effectiveSiteId,
          title: expenseTitle,
          amount: Number(amount),
          category,
          vendor: vendor.trim() || null,
          payment_status: paymentStatus,
          reference: reference.trim() || null,
          notes: notes.trim() || null,
          expense_date: dateStr,
        };
        result = await updateExpense(expenseId, updatePayload);
      } else {
        if (!pendingCreateIdRef.current) {
          pendingCreateIdRef.current = generateUUID();
        }
        const insertPayload: ExpenseInsert = {
          id: pendingCreateIdRef.current,
          site_id: effectiveSiteId,
          title: expenseTitle,
          amount: Number(amount),
          category,
          vendor: vendor.trim() || null,
          payment_method: 'Cash',
          payment_status: paymentStatus,
          reference: reference.trim() || null,
          notes: notes.trim() || null,
          expense_date: dateStr,
        };
        result = await createExpense(insertPayload);
        submittedCreateRef.current = true;
      }

      Keyboard.dismiss();
      if (isEdit) {
        setInitialSnapshot({
          title: expenseTitle,
          amount: normalizeNumericInput(amount),
          category,
          siteId: effectiveSiteId,
          vendor: normalizeFormText(vendor),
          paymentStatus,
          reference: normalizeFormText(reference),
          expenseDate: dateStr,
          notes: normalizeFormText(notes),
        });
      }
      savingRef.current = false;
      setSaving(false);
      setSavedLocally(offlineQueue.consumeEnqueuedOffline(result.id) || isOffline);
      setSavedExpenseTitle(expenseTitle);
      setShowSuccess(true);
      onSuccess?.(result);
    } catch (err) {
      savingRef.current = false;
      const message =
        err instanceof Error
          ? err.message
          : isEdit
            ? 'Failed to update expense.'
            : 'Failed to add expense.';
      setErrorKind('save');
      setErrorDialogMessage(message);
      setSaving(false);
    }
  }, [
    validate,
    saving,
    isEdit,
    hasChanges,
    expenseId,
    title,
    amount,
    effectiveSiteId,
    category,
    vendor,
    paymentStatus,
    reference,
    notes,
    expenseDate,
    isOffline,
    onSuccess,
  ]);

  const hasUnsavedChanges = isEdit
    ? hasChanges
    : Boolean(
        title.trim() ||
          amount.trim() ||
          vendor.trim() ||
          reference.trim() ||
          notes.trim(),
      );

  const { confirmDiscard, allowNextNavigation } = useUnsavedChangesGuard({
    hasUnsavedChanges: hasUnsavedChanges && !showSuccess,
    isSubmitting: saving,
  });

  const navigateBack = useCallback(() => {
    safeGoBack(router, pathname, '/(app)/expenses', navigation as unknown as StackNavigationLike);
  }, [pathname, navigation]);

  const handleSuccessClose = useCallback(() => {
    allowNextNavigation();
    setShowSuccess(false);
    navigateBack();
  }, [allowNextNavigation, navigateBack]);

  const handleCancel = useCallback(() => {
    confirmDiscard(navigateBack);
  }, [confirmDiscard, navigateBack]);

  const clearFieldError = useCallback((field: string) => {
    setErrors((e) => (e[field] ? { ...e, [field]: '' } : e));
  }, []);

  const isSubmitDisabled = !isFormValid || !hasChanges || saving || (!isEdit && showSuccess);

  return {
    isEdit,
    sitesLoading,
    siteOptions,
    title,
    setTitle,
    amount,
    setAmount,
    category,
    setCategory,
    effectiveSiteId,
    setSiteId,
    vendor,
    setVendor,
    paymentStatus,
    setPaymentStatus,
    reference,
    setReference,
    expenseDate,
    setExpenseDate,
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
    showSuccess,
    savedLocally,
    savedExpenseTitle,
    isSubmitDisabled,
    handleSave,
    handleSuccessClose,
    handleCancel,
    navigateBack,
  };
}
