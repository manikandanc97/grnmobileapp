import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { router, useNavigation, usePathname } from 'expo-router';
import { safeGoBack, type StackNavigationLike } from '@/lib/navigationHistory';
import { parseSafeDate } from '@/lib/dateUtils';
import { normalizeFormText, normalizeNumericInput } from '@/lib/formDirtyState';
import { LABOR_TRADES } from '@/lib/laborShifts';
import {
  buildSitePaymentInput,
  extractWorkGroupFromNotes,
  isSitePaymentEntryKind,
  resolveSitePaymentKind,
  toLocalYmd,
  validateSitePaymentForm,
  type SitePaymentFormState,
  type SitePaymentKind,
} from '@/lib/sitePaymentForm';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  assertEditableSiteAccountTarget,
  createSiteAccountEntry,
  updateSiteAccountEntry,
} from '@/services/siteAccounts';
import { getExpenseById } from '@/services/expenses';
import { generateUUID, offlineQueue } from '@/services/offlineQueue';
import { useSites } from '@/hooks/useSites';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useExpenseSuggestions } from '@/hooks/useExpenseSuggestions';
import type { SelectOption } from '@/components/ui/SelectField';

interface UseSitePaymentFormParams {
  mode: 'create' | 'edit';
  entryKind?: SitePaymentKind;
  siteId?: string;
  siteName?: string;
  entryId?: string;
  fallbackPath?: string;
  onSuccess?: (item: UnifiedLedgerItem) => void;
}

export function useSitePaymentForm({
  mode,
  entryKind: initialEntryKind,
  siteId: initialSiteId,
  siteName: initialSiteName,
  entryId,
  fallbackPath,
  onSuccess,
}: UseSitePaymentFormParams) {
  const isEdit = mode === 'edit';
  const pathname = usePathname();
  const navigation = useNavigation();
  const { isOffline } = useNetworkStatus();
  const { rawSites, loading: sitesLoading } = useSites();

  const [siteId, setSiteId] = useState<string>(initialSiteId?.trim() ?? '');
  const [resolvedSiteName, setResolvedSiteName] = useState<string>(initialSiteName?.trim() ?? '');
  const [entryKind, setEntryKind] = useState<SitePaymentKind>(() =>
    resolveSitePaymentKind(initialEntryKind),
  );
  const [paymentDate, setPaymentDate] = useState<Date>(() => new Date());
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [partyName, setPartyName] = useState('');
  const [workGroup, setWorkGroup] = useState('general');
  const [notes, setNotes] = useState('');

  const [initialSnapshot, setInitialSnapshot] = useState<SitePaymentFormState | null>(null);
  const [isLoadingInitial, setIsLoadingInitial] = useState(isEdit);
  const [notFound, setNotFound] = useState(false);
  const [invalidKindMessage, setInvalidKindMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [errorDialogMessage, setErrorDialogMessage] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<'load' | 'save' | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [savedLocally, setSavedLocally] = useState(false);
  const [savedTitle, setSavedTitle] = useState('');

  const savingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);
  const submittedCreateRef = useRef(false);

  const effectiveSiteId = (siteId || (!isEdit ? initialSiteId : '') || '').trim();
  const isPaymentIn = entryKind === 'payment_in';
  const isLabourAdvance = entryKind === 'labour_advance';

  const workGroupOptions: SelectOption[] = useMemo(
    () => [
      { label: 'General (Auto-match / All Trades)', value: 'general' },
      ...LABOR_TRADES.map((t) => ({ label: t.label, value: t.key })),
    ],
    [],
  );

  const suggestions = useExpenseSuggestions(effectiveSiteId);
  const descriptionSuggestions = useMemo(
    () => suggestions.getSuggestions('description', description),
    [suggestions, description],
  );
  const partySuggestions = useMemo(
    () => suggestions.getSuggestions('supplier', partyName),
    [suggestions, partyName],
  );

  const displaySiteName = useMemo(() => {
    if (resolvedSiteName) return resolvedSiteName;
    if (initialSiteName?.trim()) return initialSiteName.trim();
    const match = rawSites.find((s) => s.id === effectiveSiteId);
    if (match?.name) return match.name;
    if (sitesLoading) return 'Loading site...';
    return 'Selected Site';
  }, [resolvedSiteName, initialSiteName, rawSites, effectiveSiteId, sitesLoading]);

  const fallbackRoute = useMemo(() => {
    if (fallbackPath) return fallbackPath;
    if (effectiveSiteId) return `/(app)/sites/${effectiveSiteId}`;
    return '/(app)/sites';
  }, [fallbackPath, effectiveSiteId]);

  const siteOptions: SelectOption[] = useMemo(
    () =>
      rawSites
        .filter((s) => s.status !== 'Completed')
        .map((s) => ({ label: s.name, value: s.id, sublabel: s.location })),
    [rawSites],
  );

  useEffect(() => {
    if (!isEdit || !entryId) return;

    let isMounted = true;
    (async () => {
      try {
        setIsLoadingInitial(true);
        setNotFound(false);
        setInvalidKindMessage(null);
        const targetId = assertEditableSiteAccountTarget(entryId);
        const data = await getExpenseById(targetId);
        if (!isMounted) return;
        if (!data) {
          setNotFound(true);
          return;
        }
        if (!isSitePaymentEntryKind(data.entry_kind)) {
          setInvalidKindMessage(
            'This record is not a Payment In or Payment Out entry and cannot be edited here.',
          );
          return;
        }

        const loadedKind = data.entry_kind;
        const parsedDate = data.expense_date ? parseSafeDate(data.expense_date) : null;
        const resolvedDate = parsedDate ?? new Date();
        const loadedAmount = data.amount != null ? String(data.amount) : '';
        const loadedParty = data.vendor ?? '';
        const { workGroup: loadedWorkGroup, cleanNotes: loadedNotes } =
          extractWorkGroupFromNotes(data.notes);

        setEntryKind(loadedKind);
        setSiteId(data.site_id);
        if (data.sites?.name) {
          setResolvedSiteName(data.sites.name);
        }
        setPaymentDate(resolvedDate);
        setDescription(data.title ?? '');
        setAmount(loadedAmount);
        setPartyName(loadedParty);
        setWorkGroup(loadedWorkGroup);
        setNotes(loadedNotes);

        setInitialSnapshot({
          siteId: data.site_id,
          entryKind: loadedKind,
          date: toLocalYmd(resolvedDate),
          description: normalizeFormText(data.title),
          amount: normalizeNumericInput(loadedAmount),
          partyName: normalizeFormText(loadedParty),
          workGroup: loadedWorkGroup,
          notes: normalizeFormText(loadedNotes),
        });
      } catch (err) {
        if (!isMounted) return;
        setErrorKind('load');
        setErrorDialogMessage(
          err instanceof Error ? err.message : 'Failed to load payment details.',
        );
      } finally {
        if (isMounted) setIsLoadingInitial(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [isEdit, entryId]);

  const currentFormState: SitePaymentFormState = useMemo(
    () => ({
      siteId: effectiveSiteId,
      entryKind,
      date: toLocalYmd(paymentDate),
      description,
      amount,
      partyName,
      workGroup,
      notes,
    }),
    [effectiveSiteId, entryKind, paymentDate, description, amount, partyName, workGroup, notes],
  );

  const isFormValid = useMemo(
    () => validateSitePaymentForm(currentFormState).valid,
    [currentFormState],
  );

  const hasChanges = useMemo(() => {
    if (!isEdit) return true;
    if (!initialSnapshot) return false;
    return (
      currentFormState.entryKind !== initialSnapshot.entryKind ||
      currentFormState.date !== initialSnapshot.date ||
      normalizeFormText(currentFormState.description) !== normalizeFormText(initialSnapshot.description) ||
      normalizeNumericInput(currentFormState.amount) !== normalizeNumericInput(initialSnapshot.amount) ||
      normalizeFormText(currentFormState.partyName) !== normalizeFormText(initialSnapshot.partyName) ||
      (currentFormState.workGroup ?? 'general') !== (initialSnapshot.workGroup ?? 'general') ||
      normalizeFormText(currentFormState.notes) !== normalizeFormText(initialSnapshot.notes)
    );
  }, [isEdit, initialSnapshot, currentFormState]);

  const hasUnsavedChanges = isEdit
    ? hasChanges
    : Boolean(description.trim() || amount.trim() || partyName.trim() || notes.trim());

  const { confirmDiscard, allowNextNavigation } = useUnsavedChangesGuard({
    hasUnsavedChanges: hasUnsavedChanges && !showSuccess,
    isSubmitting: saving,
  });

  const handleSave = useCallback(async () => {
    if (savingRef.current || saving || (!isEdit && submittedCreateRef.current)) return;
    if (isEdit && !hasChanges) return;

    const validation = validateSitePaymentForm(currentFormState);
    if (!validation.valid || validation.computedAmount === null) {
      setErrors(validation.errors);
      return;
    }

    savingRef.current = true;
    setSaving(true);

    try {
      const payload = buildSitePaymentInput(currentFormState, validation.computedAmount);
      let result: UnifiedLedgerItem;

      if (isEdit) {
        if (!entryId) {
          throw new Error('Payment ID is missing for update.');
        }
        result = await updateSiteAccountEntry(entryId, payload);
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
      if (isEdit) {
        setInitialSnapshot({
          siteId: currentFormState.siteId,
          entryKind: currentFormState.entryKind,
          date: currentFormState.date,
          description: normalizeFormText(currentFormState.description),
          amount: normalizeNumericInput(currentFormState.amount),
          partyName: normalizeFormText(currentFormState.partyName),
          workGroup: currentFormState.workGroup ?? 'general',
          notes: normalizeFormText(currentFormState.notes),
        });
      }
      void suggestions.recordSavedEntry({
        siteId: payload.siteId,
        description: payload.description,
        supplierName: payload.supplierName,
        date: payload.date,
      });
      savingRef.current = false;
      setSaving(false);
      setSavedLocally(offlineQueue.consumeEnqueuedOffline(result.sourceId) || isOffline);
      setSavedTitle(payload.description);
      setShowSuccess(true);
      onSuccess?.(result);
    } catch (err) {
      savingRef.current = false;
      setSaving(false);
      setErrorKind('save');
      setErrorDialogMessage(
        err instanceof Error
          ? err.message
          : isEdit
            ? 'Failed to update payment.'
            : 'Failed to save payment.',
      );
    }
  }, [saving, isEdit, hasChanges, currentFormState, entryId, isOffline, onSuccess, suggestions]);

  const navigateBack = useCallback(() => {
    safeGoBack(router, pathname, fallbackRoute, navigation as unknown as StackNavigationLike);
  }, [pathname, fallbackRoute, navigation]);

  const handleSuccessClose = useCallback(() => {
    allowNextNavigation();
    setShowSuccess(false);
    navigateBack();
  }, [allowNextNavigation, navigateBack]);

  const handleCancel = useCallback(() => {
    confirmDiscard(navigateBack);
  }, [confirmDiscard, navigateBack]);

  const clearFieldError = useCallback((field: string) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: '' } : prev));
  }, []);

  const kindLabel = isPaymentIn
    ? 'Payment In'
    : isLabourAdvance
      ? 'Labour Advance'
      : 'Payment Out';

  const isSubmitDisabled = !isFormValid || !hasChanges || saving || (!isEdit && showSuccess);

  return {
    isEdit,
    isOffline,
    isPaymentIn,
    isLabourAdvance,
    kindLabel,
    fallbackRoute,
    displaySiteName,
    sitesLoading,
    siteOptions,
    workGroupOptions,
    entryKind,
    setEntryKind,
    effectiveSiteId,
    setSiteId,
    paymentDate,
    setPaymentDate,
    description,
    setDescription,
    amount,
    setAmount,
    partyName,
    setPartyName,
    workGroup,
    setWorkGroup,
    notes,
    setNotes,
    isLoadingInitial,
    notFound,
    invalidKindMessage,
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
    savedTitle,
    isSubmitDisabled,
    suggestionsLoading: suggestions.loading,
    searchingField: suggestions.searchingField,
    descriptionSuggestions,
    partySuggestions,
    scheduleRemoteSearch: suggestions.scheduleRemoteSearch,
    cancelPendingSearch: suggestions.cancelPendingSearch,
    handleSave,
    handleSuccessClose,
    handleCancel,
    navigateBack,
  };
}
