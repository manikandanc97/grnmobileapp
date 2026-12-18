import React, {
  ComponentRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Dimensions,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';

import { Text } from '@/components/primitives/text';
import { IconSizes, Spacing } from '@/constants/theme';
import { cn } from '@/lib/utils';
import { appDialog } from '@/lib/appDialog';
import { parseSafeDate } from '@/lib/dateUtils';
import { LABOR_TRADES, type CustomWorkPreset } from '@/lib/laborShifts';
import {
  buildQuickExpenseInput,
  formatCurrency,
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

import { AutocompleteField } from '@/components/ui/AutocompleteField';
import {
  BottomSheetModal,
  BottomSheetScrollView,
} from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { DateField } from '@/components/ui/DateField';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { FormField } from '@/components/ui/FormField';
import { FormContext, type FormContextValue } from '@/components/ui/KeyboardAwareForm';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { SelectField, type SelectOption } from '@/components/ui/SelectField';
import { TextField } from '@/components/ui/TextField';
import { ExpenseFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';

export interface SiteQuickExpenseModalProps {
  visible: boolean;
  mode: 'create' | 'edit';
  siteId?: string;
  siteName: string;
  entryId?: string;
  onClose: () => void;
  onSaved?: (item: UnifiedLedgerItem) => void | Promise<void>;
}

const UNIT_PRESETS = ['Sq Ft', 'Bags', 'Nos', 'Cft', 'Trips'] as const;

export function SiteQuickExpenseModal(props: SiteQuickExpenseModalProps) {
  if (!props.visible) return null;
  return <SiteQuickExpenseModalContent {...props} />;
}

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

function SiteQuickExpenseModalContent({
  visible,
  mode,
  siteId,
  siteName,
  entryId,
  onClose,
  onSaved,
}: SiteQuickExpenseModalProps) {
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
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  const amountInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const quantityInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const unitInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const rateInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const supplierInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const savingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);
  const submittedCreateRef = useRef(false);
  const loadedRawEntryKindRef = useRef<string | null>(null);

  // Modal-scoped keyboard/scroll tracking so AutocompleteField keeps suggestions visible above keyboard
  const scrollContainerRef = useRef<ComponentRef<typeof View>>(null);
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollYRef = useRef(0);
  const fieldRefs = useRef<Map<string, React.RefObject<any>>>(new Map());
  const activeFieldIdRef = useRef<string | null>(null);
  const keyboardHeightRef = useRef(0);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollToField = useCallback((id: string) => {
    if (!id) return;
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
    }

    scrollTimerRef.current = setTimeout(() => {
      const fieldRef = fieldRefs.current.get(id);
      const scrollNode = scrollViewRef.current;
      const containerNode = scrollContainerRef.current;
      if (!fieldRef?.current || !scrollNode || !containerNode) return;

      if (
        typeof containerNode.measureInWindow !== 'function' ||
        typeof fieldRef.current.measureInWindow !== 'function'
      ) {
        return;
      }

      containerNode.measureInWindow((_svX, svY, _svW, svH) => {
        fieldRef.current?.measureInWindow?.((_fX: number, fY: number, _fW: number, fH: number) => {
          const windowHeight = Dimensions.get('window').height;
          const kbTop =
            keyboardHeightRef.current > 0
              ? windowHeight - keyboardHeightRef.current
              : windowHeight;
          const effectiveVisibleBottom = Math.min(svY + svH, kbTop);
          const margin = Spacing.md;

          if (fY + fH > effectiveVisibleBottom - margin) {
            const delta = fY + fH - (effectiveVisibleBottom - margin);
            scrollNode.scrollTo({
              y: Math.max(0, scrollYRef.current + delta),
              animated: true,
            });
          } else if (fY < svY + margin) {
            const delta = fY - (svY + margin);
            scrollNode.scrollTo({
              y: Math.max(0, scrollYRef.current + delta),
              animated: true,
            });
          }
        });
      });
    }, 80);
  }, []);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        keyboardHeightRef.current = e.endCoordinates?.height ?? 0;
        setIsKeyboardVisible(true);
        if (activeFieldIdRef.current) {
          scrollToField(activeFieldIdRef.current);
        }
      },
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        keyboardHeightRef.current = 0;
        setIsKeyboardVisible(false);
      },
    );

    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
    };
  }, [scrollToField]);

  const registerField = useCallback((id: string, ref: React.RefObject<any>) => {
    fieldRefs.current.set(id, ref);
  }, []);

  const unregisterField = useCallback((id: string) => {
    fieldRefs.current.delete(id);
  }, []);

  const onFieldFocus = useCallback(
    (id: string) => {
      activeFieldIdRef.current = id;
      if (keyboardHeightRef.current > 0) {
        scrollToField(id);
      }
    },
    [scrollToField],
  );

  const onFieldBlur = useCallback((id: string) => {
    if (activeFieldIdRef.current === id) {
      activeFieldIdRef.current = null;
    }
  }, []);

  const formContextValue = useMemo<FormContextValue>(
    () => ({
      registerField,
      unregisterField,
      onFieldFocus,
      onFieldBlur,
      scrollToField,
    }),
    [registerField, unregisterField, onFieldFocus, onFieldBlur, scrollToField],
  );

  useEffect(() => {
    let cancelled = false;
    if (!visible || !effectiveSiteId) {
      return;
    }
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
          description: (data.title ?? '').trim(),
          entryMode: loadedMode,
          directAmount: loadedDirectAmount.trim(),
          quantity: loadedQuantity.trim(),
          unit: loadedUnit.trim(),
          rate: loadedRate.trim(),
          supplierName: loadedSupplier.trim(),
          notes: loadedNotes.trim(),
        });
      } catch (err) {
        if (!isMounted) return;
        setErrorKind('load');
        setErrorDialogMessage(
          err instanceof Error ? err.message : 'Failed to load expense details.',
        );
      } finally {
        if (isMounted) {
          setIsLoadingInitial(false);
        }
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

  const supplierSuggestions = useMemo(
    () => getSuggestions('supplier', supplierName),
    [getSuggestions, supplierName],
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
      currentFormState.description.trim() !== initialSnapshot.description ||
      currentFormState.entryMode !== initialSnapshot.entryMode ||
      currentFormState.directAmount.trim() !== initialSnapshot.directAmount ||
      currentFormState.quantity.trim() !== initialSnapshot.quantity ||
      currentFormState.unit.trim() !== initialSnapshot.unit ||
      currentFormState.rate.trim() !== initialSnapshot.rate ||
      currentFormState.supplierName.trim() !== initialSnapshot.supplierName ||
      currentFormState.notes.trim() !== initialSnapshot.notes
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
      void recordSavedEntry({
        siteId: payload.siteId,
        description: payload.description,
        supplierName: payload.supplierName,
        date: payload.date,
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
  }, [saving, isEdit, currentFormState, entryId, isOffline, onClose, onSaved, recordSavedEntry]);

  const isSubmitDisabled =
    !isFormValid ||
    !hasChanges ||
    saving ||
    isLoadingInitial ||
    (isEdit && notFound);
  const showMutedDisabled = isSubmitDisabled && !saving;

  const footer =
    !isLoadingInitial && !(isEdit && notFound) ? (
      <View className="flex-row gap-smd">
        <Button
          title="Cancel"
          variant="outline"
          onPress={handleCancel}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
          className="flex-1"
          disabled={saving}
        />
        <Button
          title={saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Save Expense'}
          icon={
            <AppIcon
              name="save"
              size={IconSizes.sm}
              tone={showMutedDisabled ? 'muted' : 'onPrimary'}
            />
          }
          onPress={handleSave}
          className={cn(
            'flex-1',
            showMutedDisabled && 'bg-surface-muted border border-border opacity-100',
          )}
          textClassName={showMutedDisabled ? 'text-muted' : undefined}
          loading={saving}
          disabled={isSubmitDisabled}
        />
      </View>
    ) : undefined;

  return (
    <BottomSheetModal
      visible={visible}
      title={isEdit ? 'Edit Expense' : 'Add Expense'}
      titleIcon={
        <AppIcon
          name={isEdit ? 'edit' : isLabourAdvance ? 'advance' : 'expense'}
          size={IconSizes.md}
          tone="brand"
        />
      }
      subtitle={siteName || 'Selected Site'}
      onClose={handleCancel}
      closeAccessibilityLabel="Close expense modal"
      dismissible={!saving}
      dismissOnBackdropPress={!saving}
      confirmOnDismiss={hasUnsavedChanges}
      footer={footer}
      maxHeight="90%"
    >
      {isLoadingInitial ? (
        <View className="my-md">
          <ExpenseFormSkeleton />
        </View>
      ) : isEdit && notFound ? (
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
              keyboardDismissMode="on-drag"
              nestedScrollEnabled
              onScroll={(e) => {
                scrollYRef.current = e.nativeEvent.contentOffset.y;
              }}
              className="max-h-110 pt-xs"
              contentContainerStyle={{
                gap: Spacing.smd,
                paddingBottom: isKeyboardVisible ? Spacing.xl : Spacing.sm,
              }}
            >
              <View className="gap-xs">
                <View className="flex-row items-center justify-between">
                  <Text variant="default" className="text-form-label text-heading">
                    Entry Type
                  </Text>
                  <HelpInfoButton
                    helpId="expense.add_entry"
                    calculation={
                      !isLabourAdvance && entryMode === 'quantity_rate'
                        ? ({
                            heading: 'Automatic Amount Calculation',
                            formula: 'Calculated Total = Quantity × Rate',
                            rows: [
                              {
                                label: 'Quantity',
                                value: `${quantity.trim() || '0'}${unit.trim() ? ` ${unit.trim()}` : ''}`,
                              },
                              {
                                label: 'Rate',
                                value: formatCurrency(parseFloat(rate) || 0),
                                operator: '×',
                              },
                              {
                                label: 'Calculated Total',
                                value: formatCurrency(computedAmount ?? 0),
                                operator: '=',
                                isResult: true,
                              },
                            ],
                          } satisfies HelpCalculationData)
                        : null
                    }
                    accessibilityLabel="Help for Expense Entry Type and Modes"
                  />
                </View>
                <SegmentedControl<QuickExpenseEntryKind>
                  variant="subtle"
                  disabled={saving}
                  value={entryKind}
                  onChange={(nextKind) => {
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
                  }}
                  options={[
                    {
                      key: 'expense',
                      label: 'Expense',
                      icon: (active) => (
                        <AppIcon
                          name="expense"
                          size={IconSizes.sm}
                          tone={active ? 'brand' : 'secondary'}
                        />
                      ),
                    },
                    {
                      key: 'labour_advance',
                      label: 'Labour Advance',
                      icon: (active) => (
                        <AppIcon
                          name="advance"
                          size={IconSizes.sm}
                          tone={active ? 'brand' : 'secondary'}
                        />
                      ),
                    },
                  ]}
                />
              </View>

              {isLabourAdvance ? (
                <FormField
                  id="workGroup"
                  label="Work Group (for Weekly Deduction)"
                  className="mb-0"
                >
                  <SelectField
                    value={workGroup}
                    options={workGroupOptions}
                    onChange={setWorkGroup}
                    placeholder="Select work group"
                    leftIcon={<AppIcon name="hardHat" size={IconSizes.md} tone="secondary" />}
                    disabled={saving}
                  />
                </FormField>
              ) : null}

              <FormField id="date" label="Date" required error={errors.date} className="mb-0">
                <DateField
                  value={expenseDate}
                  onChange={(d) => {
                    setExpenseDate(d);
                    if (errors.date) setErrors((prev) => ({ ...prev, date: '' }));
                  }}
                  error={errors.date}
                  disabled={saving}
                />
              </FormField>

              <FormField
                id="description"
                label="Description"
                required
                error={errors.description}
                className="mb-0"
              >
                <AutocompleteField
                  id="description"
                  placeholder={
                    isLabourAdvance
                      ? 'e.g. Mason Advance, Painter Advance'
                      : 'e.g. Cement, Sand, Electrical, JCB, Centring'
                  }
                  value={description}
                  suggestions={descriptionSuggestions}
                  loadingSuggestions={suggestionsLoading || searchingField === 'description'}
                  isOffline={isOffline}
                  onChangeText={(v) => {
                    setDescription(v);
                    if (errors.description) setErrors((prev) => ({ ...prev, description: '' }));
                    scheduleRemoteSearch('description', v);
                  }}
                  onSelectSuggestion={(selected) => {
                    setDescription(selected);
                    if (errors.description) setErrors((prev) => ({ ...prev, description: '' }));
                  }}
                  onDismissSuggestions={cancelPendingSearch}
                  returnKeyType="next"
                  nextFieldRef={
                    isLabourAdvance || entryMode === 'lump_sum'
                      ? amountInputRef
                      : quantityInputRef
                  }
                  error={errors.description}
                  editable={!saving}
                />
              </FormField>

              {!isLabourAdvance ? (
                <FormField label="Entry Mode" className="mb-0">
                  <SegmentedControl<ExpenseEntryMode>
                    variant="subtle"
                    disabled={saving}
                    value={entryMode}
                    onChange={handleModeChange}
                    options={[
                      {
                        key: 'lump_sum',
                        label: 'Direct Amount',
                        icon: (active) => (
                          <AppIcon
                            name="currency"
                            size={IconSizes.sm}
                            tone={active ? 'brand' : 'secondary'}
                          />
                        ),
                      },
                      {
                        key: 'quantity_rate',
                        label: 'Quantity × Rate',
                        icon: (active) => (
                          <AppIcon
                            name="quantity"
                            size={IconSizes.sm}
                            tone={active ? 'brand' : 'secondary'}
                          />
                        ),
                      },
                    ]}
                  />
                </FormField>
              ) : null}

              {isLabourAdvance || entryMode === 'lump_sum' ? (
                <FormField
                  id="directAmount"
                  label="Amount (₹)"
                  required
                  error={errors.directAmount}
                  className="mb-0"
                >
                  <TextField
                    ref={amountInputRef}
                    id="directAmount"
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                    value={directAmount}
                    onChangeText={(v) => {
                      setDirectAmount(v);
                      if (errors.directAmount) {
                        setErrors((prev) => ({ ...prev, directAmount: '' }));
                      }
                    }}
                    leftIcon={
                      <AppIcon
                        name="currency"
                        size={IconSizes.md}
                        tone={errors.directAmount ? 'error' : 'brand'}
                      />
                    }
                    containerClassName={errors.directAmount ? undefined : 'bg-brand-bg'}
                    className={directAmount.length > 0 ? 'font-semibold text-heading' : undefined}
                    error={errors.directAmount}
                    editable={!saving}
                    returnKeyType="next"
                    nextFieldRef={supplierInputRef}
                  />
                </FormField>
              ) : (
                <View className="gap-sm">
                  <View className="flex-row gap-sm">
                    <FormField
                      id="quantity"
                      label="Quantity"
                      required
                      error={errors.quantity}
                      className="flex-1 mb-0"
                    >
                      <TextField
                        ref={quantityInputRef}
                        id="quantity"
                        placeholder="e.g. 80"
                        keyboardType="decimal-pad"
                        value={quantity}
                        onChangeText={(v) => {
                          setQuantity(v);
                          if (errors.quantity) setErrors((prev) => ({ ...prev, quantity: '' }));
                        }}
                        leftIcon={<AppIcon name="quantity" size={IconSizes.sm} tone="muted" />}
                        error={errors.quantity}
                        editable={!saving}
                        returnKeyType="next"
                        nextFieldRef={unitInputRef}
                      />
                    </FormField>

                    <FormField
                      id="unit"
                      label="Unit"
                      error={errors.unit}
                      className="flex-1 mb-0"
                    >
                      <TextField
                        ref={unitInputRef}
                        id="unit"
                        placeholder="Sq Ft, Bags, Nos"
                        maxLength={30}
                        value={unit}
                        onChangeText={(v) => {
                          setUnit(v);
                          if (errors.unit) setErrors((prev) => ({ ...prev, unit: '' }));
                        }}
                        leftIcon={<AppIcon name="unit" size={IconSizes.sm} tone="muted" />}
                        error={errors.unit}
                        editable={!saving}
                        returnKeyType="next"
                        nextFieldRef={rateInputRef}
                      />
                    </FormField>
                  </View>

                  <View className="flex-row flex-wrap gap-xs mt-xs">
                    {UNIT_PRESETS.map((preset) => {
                      const active = unit.trim().toLowerCase() === preset.toLowerCase();
                      return (
                        <Pressable
                          key={preset}
                          accessibilityRole="button"
                          accessibilityLabel={`Use unit ${preset}`}
                          disabled={saving}
                          onPress={() => {
                            setUnit(preset);
                            if (errors.unit) setErrors((prev) => ({ ...prev, unit: '' }));
                          }}
                          className={cn(
                            'px-smd py-1 rounded-full border',
                            active
                              ? 'bg-brand-bg border-brand'
                              : 'bg-surface-muted border-border'
                          )}
                        >
                          <Text
                            variant="muted"
                            className={cn(
                              'font-semibold',
                              active ? 'text-brand' : 'text-foreground-secondary'
                            )}
                          >
                            {preset}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <FormField
                    id="rate"
                    label="Rate (₹)"
                    required
                    error={errors.rate}
                    className="mb-0"
                  >
                    <TextField
                      ref={rateInputRef}
                      id="rate"
                      placeholder="e.g. 320 or 10.70"
                      keyboardType="decimal-pad"
                      value={rate}
                      onChangeText={(v) => {
                        setRate(v);
                        if (errors.rate) setErrors((prev) => ({ ...prev, rate: '' }));
                      }}
                      leftIcon={<AppIcon name="currency" size={IconSizes.sm} tone="muted" />}
                      error={errors.rate}
                      editable={!saving}
                      returnKeyType="next"
                      nextFieldRef={supplierInputRef}
                    />
                  </FormField>
                </View>
              )}

              {!isLabourAdvance && entryMode === 'quantity_rate' ? (
                <View className="bg-brand-bg border border-border-subtle rounded-input px-md py-smd">
                  <View className="flex-row items-center justify-between gap-sm">
                    <Text variant="default" className="text-form-label text-foreground-secondary">
                      Calculated Total
                    </Text>
                    <Text variant="default" className="text-financial-large text-brand">
                      {formatCurrency(computedAmount ?? 0)}
                    </Text>
                  </View>
                  {formulaPreview ? (
                    <Text variant="muted" className="text-foreground mt-xs">
                      {formulaPreview}
                    </Text>
                  ) : (
                    <Text variant="muted" className="text-muted mt-xs">
                      Enter quantity and rate to calculate total
                    </Text>
                  )}
                </View>
              ) : null}

              <FormField
                id="supplierName"
                label={
                  isLabourAdvance
                    ? 'Worker / Recipient (Optional)'
                    : 'Supplier / Shop (Optional)'
                }
                className="mb-0"
              >
                <AutocompleteField
                  ref={supplierInputRef}
                  id="supplierName"
                  placeholder={
                    isLabourAdvance
                      ? 'e.g. Murugan, Painting Team'
                      : 'e.g. Sri Lakshmi Traders'
                  }
                  value={supplierName}
                  suggestions={supplierSuggestions}
                  loadingSuggestions={suggestionsLoading || searchingField === 'supplier'}
                  isOffline={isOffline}
                  onChangeText={(v) => {
                    setSupplierName(v);
                    scheduleRemoteSearch('supplier', v);
                  }}
                  onSelectSuggestion={(selected) => {
                    setSupplierName(selected);
                  }}
                  onDismissSuggestions={cancelPendingSearch}
                  leftIcon={<AppIcon name="supplier" size={IconSizes.sm} tone="muted" />}
                  editable={!saving}
                />
              </FormField>

              <OptionalDetails
                initiallyOpen={Boolean(notes.trim())}
                title="Notes (optional)"
              >
                <FormField id="notes" label="Notes" className="mb-0">
                  <TextField
                    id="notes"
                    placeholder="Add any extra details or bill info..."
                    multiline
                    numberOfLines={3}
                    value={notes}
                    onChangeText={setNotes}
                    editable={!saving}
                  />
                </FormField>
              </OptionalDetails>
            </BottomSheetScrollView>
          </View>
        </FormContext.Provider>
      )}

      <ErrorDialog
        visible={Boolean(errorDialogMessage)}
        message={errorDialogMessage || 'Something went wrong.'}
        onClose={() => {
          setErrorDialogMessage(null);
          setErrorKind(null);
        }}
        onRetry={errorKind === 'save' ? handleSave : undefined}
      />
    </BottomSheetModal>
  );
}
