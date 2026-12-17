import React, { ComponentRef, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, Keyboard } from 'react-native';
import { router, usePathname, useNavigation } from 'expo-router';
import {
  Building2,
  Check,
  IndianRupee,
  Store,
  Hash,
  Tag,
} from 'lucide-react-native';

import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { UiStyles } from '@/constants/uiStyles';
import { safeGoBack, type StackNavigationLike } from '@/lib/navigationHistory';
import { parseSafeDate } from '@/lib/dateUtils';
import {
  buildQuickExpenseInput,
  formatCurrency,
  getQuickExpenseFormulaPreview,
  resolveQuickExpenseAmount,
  toLocalYmd,
  validateQuickExpenseForm,
  type QuickExpenseFormState,
} from '@/lib/quickExpenseForm';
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
import type { ExpenseEntryMode } from '@/types/database';

import { FormScreen } from '@/components/ui/FormScreen';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
import { AutocompleteField } from '@/components/ui/AutocompleteField';
import { DateField } from '@/components/ui/DateField';
import { SelectField, type SelectOption } from '@/components/ui/SelectField';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { Button } from '@/components/ui/Button';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ExpenseFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';

export interface QuickExpenseFormProps {
  mode: 'create' | 'edit';
  siteId?: string;
  siteName?: string;
  entryId?: string;
  fallbackPath?: string;
  onSuccess?: (item: UnifiedLedgerItem) => void;
}

export function QuickExpenseForm({
  mode,
  siteId: initialSiteId,
  siteName: initialSiteName,
  entryId,
  fallbackPath,
  onSuccess,
}: QuickExpenseFormProps) {
  const isEdit = mode === 'edit';
  const pathname = usePathname();
  const navigation = useNavigation();
  const { isOffline } = useNetworkStatus();
  const { rawSites, loading: sitesLoading } = useSites();

  const [siteId, setSiteId] = useState<string>(initialSiteId?.trim() ?? '');
  const [resolvedSiteName, setResolvedSiteName] = useState<string>(initialSiteName?.trim() ?? '');
  const [expenseDate, setExpenseDate] = useState<Date>(() => new Date());
  const [description, setDescription] = useState('');
  const [entryMode, setEntryMode] = useState<ExpenseEntryMode>('lump_sum');
  const [directAmount, setDirectAmount] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('');
  const [rate, setRate] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [notes, setNotes] = useState('');

  const [initialSnapshot, setInitialSnapshot] = useState<QuickExpenseFormState | null>(null);
  const [isLoadingInitial, setIsLoadingInitial] = useState(isEdit);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [errorDialogMessage, setErrorDialogMessage] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<'load' | 'save' | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [savedLocally, setSavedLocally] = useState(false);
  const [savedTitle, setSavedTitle] = useState('');

  const amountInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const quantityInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const unitInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const rateInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const supplierInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const savingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);
  const submittedCreateRef = useRef(false);

  const effectiveSiteId = (siteId || (!isEdit ? initialSiteId : '') || '').trim();

  const {
    loading: suggestionsLoading,
    searchingField,
    getSuggestions,
    scheduleRemoteSearch,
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

        const loadedMode: ExpenseEntryMode =
          data.entry_mode === 'quantity_rate' ? 'quantity_rate' : 'lump_sum';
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
        const loadedNotes = data.notes ?? '';

        setSiteId(data.site_id);
        if (data.sites?.name) {
          setResolvedSiteName(data.sites.name);
        }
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

  const currentFormState: QuickExpenseFormState = useMemo(
    () => ({
      siteId: effectiveSiteId,
      date: toLocalYmd(expenseDate),
      description,
      entryMode,
      directAmount,
      quantity,
      unit,
      rate,
      supplierName,
      notes,
    }),
    [
      effectiveSiteId,
      expenseDate,
      description,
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

  const hasChanges = useMemo(() => {
    if (!isEdit) return true;
    if (!initialSnapshot) return false;
    return (
      currentFormState.date !== initialSnapshot.date ||
      currentFormState.description.trim() !== initialSnapshot.description ||
      currentFormState.entryMode !== initialSnapshot.entryMode ||
      currentFormState.directAmount.trim() !== initialSnapshot.directAmount ||
      currentFormState.quantity.trim() !== initialSnapshot.quantity ||
      currentFormState.unit.trim() !== initialSnapshot.unit ||
      currentFormState.rate.trim() !== initialSnapshot.rate ||
      currentFormState.supplierName.trim() !== initialSnapshot.supplierName ||
      currentFormState.notes.trim() !== initialSnapshot.notes
    );
  }, [isEdit, initialSnapshot, currentFormState]);

  const hasUnsavedChanges = isEdit
    ? hasChanges
    : Boolean(
        description.trim() ||
          directAmount.trim() ||
          quantity.trim() ||
          unit.trim() ||
          rate.trim() ||
          supplierName.trim() ||
          notes.trim(),
      );

  const { confirmDiscard, allowNextNavigation } = useUnsavedChangesGuard({
    hasUnsavedChanges: hasUnsavedChanges && !showSuccess,
    isSubmitting: saving,
  });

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
      void recordSavedEntry({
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
            ? 'Failed to update expense.'
            : 'Failed to save expense.',
      );
    }
  }, [saving, isEdit, currentFormState, entryId, isOffline, onSuccess, recordSavedEntry]);

  const handleSuccessClose = useCallback(() => {
    allowNextNavigation();
    setShowSuccess(false);
    safeGoBack(router, pathname, fallbackRoute, navigation as unknown as StackNavigationLike);
  }, [allowNextNavigation, pathname, fallbackRoute, navigation]);

  const handleCancel = useCallback(() => {
    confirmDiscard(() =>
      safeGoBack(router, pathname, fallbackRoute, navigation as unknown as StackNavigationLike),
    );
  }, [confirmDiscard, pathname, fallbackRoute, navigation]);

  if (isLoadingInitial) {
    return (
      <FormScreen
        title="Edit Expense"
        subtitle="Loading expense details..."
        showBack
        fallback={fallbackRoute}
      >
        <ExpenseFormSkeleton />
      </FormScreen>
    );
  }

  if (isEdit && notFound) {
    return (
      <FormScreen
        title="Expense Not Found"
        subtitle="This expense record is no longer available."
        showBack
        fallback={fallbackRoute}
      >
        <EmptyState
          title="Expense not found"
          description="It may have been deleted or belongs to a removed site."
          actionLabel="Go Back"
          onAction={() =>
            safeGoBack(router, pathname, fallbackRoute, navigation as unknown as StackNavigationLike)
          }
        />
      </FormScreen>
    );
  }

  const showSiteBanner = Boolean(initialSiteId || isEdit);

  return (
    <FormScreen
      title={isEdit ? 'Edit Expense' : 'Quick Expense'}
      subtitle={
        isEdit
          ? 'Update this site expense entry.'
          : 'Record a site expense in seconds.'
      }
      showBack
      onBack={handleCancel}
      fallback={fallbackRoute}
      bottomBar={
        <BottomActionBar>
          <Button
            title="Cancel"
            variant="secondary"
            onPress={handleCancel}
            disabled={saving}
          />
          <Button
            title={isEdit ? 'Save Changes' : 'Save Expense'}
            variant="primary"
            icon={<Check size={18} color={Colors.light.onPrimary} />}
            onPress={handleSave}
            loading={saving}
            disabled={!isFormValid || !hasChanges || saving || (!isEdit && showSuccess)}
            style={styles.saveBtn}
          />
        </BottomActionBar>
      }
    >
      {/* SITE CONTEXT */}
      {showSiteBanner ? (
        <View style={styles.siteBanner}>
          <View style={styles.siteBannerIcon}>
            <Building2 size={18} color={Colors.light.brand} />
          </View>
          <View style={styles.siteBannerTextWrap}>
            <Text style={styles.siteBannerLabel}>Site</Text>
            <Text style={styles.siteBannerName} numberOfLines={1}>
              {displaySiteName}
            </Text>
          </View>
        </View>
      ) : (
        <View style={styles.section}>
          <FormField id="site" label="Site" required error={errors.site}>
            <SelectField
              value={effectiveSiteId}
              options={siteOptions}
              onChange={(v) => {
                setSiteId(v);
                if (errors.site) setErrors((prev) => ({ ...prev, site: '' }));
              }}
              placeholder={sitesLoading ? 'Loading sites...' : 'Select a site'}
              leftIcon={<Building2 size={18} color={Colors.light.textMuted} />}
              error={errors.site}
            />
          </FormField>
        </View>
      )}

      {/* CORE ENTRY DETAILS */}
      <View style={styles.section}>
        <FormField id="date" label="Date" required error={errors.date}>
          <DateField
            value={expenseDate}
            onChange={(d) => {
              setExpenseDate(d);
              if (errors.date) setErrors((prev) => ({ ...prev, date: '' }));
            }}
            error={errors.date}
          />
        </FormField>

        <FormField id="description" label="Description" required error={errors.description}>
          <AutocompleteField
            id="description"
            placeholder="e.g. Earth Work JCB, Cement, Brick"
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
            returnKeyType="next"
            nextFieldRef={entryMode === 'lump_sum' ? amountInputRef : quantityInputRef}
            error={errors.description}
            editable={!saving}
          />
        </FormField>

        <FormField label="Entry Mode">
          <View style={styles.segmentedRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: entryMode === 'lump_sum' }}
              style={[
                styles.modeChip,
                entryMode === 'lump_sum' && styles.modeChipActive,
              ]}
              onPress={() => handleModeChange('lump_sum')}
              disabled={saving}
            >
              <Text
                style={[
                  styles.modeChipText,
                  entryMode === 'lump_sum' && styles.modeChipTextActive,
                ]}
              >
                Direct Amount
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: entryMode === 'quantity_rate' }}
              style={[
                styles.modeChip,
                entryMode === 'quantity_rate' && styles.modeChipActive,
              ]}
              onPress={() => handleModeChange('quantity_rate')}
              disabled={saving}
            >
              <Text
                style={[
                  styles.modeChipText,
                  entryMode === 'quantity_rate' && styles.modeChipTextActive,
                ]}
              >
                Quantity × Rate
              </Text>
            </Pressable>
          </View>
        </FormField>

        {entryMode === 'lump_sum' ? (
          <FormField
            id="directAmount"
            label="Amount (₹)"
            required
            error={errors.directAmount}
            style={styles.lastField}
          >
            <TextField
              ref={amountInputRef}
              id="directAmount"
              placeholder="0.00"
              keyboardType="decimal-pad"
              value={directAmount}
              onChangeText={(v) => {
                setDirectAmount(v);
                if (errors.directAmount) setErrors((prev) => ({ ...prev, directAmount: '' }));
              }}
              leftIcon={<IndianRupee size={18} color={Colors.light.textMuted} />}
              error={errors.directAmount}
              editable={!saving}
              returnKeyType="next"
              nextFieldRef={supplierInputRef}
            />
          </FormField>
        ) : (
          <View>
            <View style={styles.qtyUnitRow}>
              <FormField
                id="quantity"
                label="Quantity"
                required
                error={errors.quantity}
                style={styles.qtyCol}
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
                  leftIcon={<Hash size={17} color={Colors.light.textMuted} />}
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
                style={styles.unitCol}
              >
                <TextField
                  ref={unitInputRef}
                  id="unit"
                  placeholder="Bags, Nos"
                  maxLength={30}
                  value={unit}
                  onChangeText={(v) => {
                    setUnit(v);
                    if (errors.unit) setErrors((prev) => ({ ...prev, unit: '' }));
                  }}
                  leftIcon={<Tag size={17} color={Colors.light.textMuted} />}
                  error={errors.unit}
                  editable={!saving}
                  returnKeyType="next"
                  nextFieldRef={rateInputRef}
                />
              </FormField>
            </View>

            <FormField id="rate" label="Rate (₹)" required error={errors.rate}>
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
                leftIcon={<IndianRupee size={18} color={Colors.light.textMuted} />}
                error={errors.rate}
                editable={!saving}
                returnKeyType="next"
                nextFieldRef={supplierInputRef}
              />
            </FormField>

            <View style={styles.calculatedBox}>
              <View style={styles.calculatedHeader}>
                <Text style={styles.calculatedLabel}>Calculated Amount</Text>
                <Text style={styles.calculatedValue}>
                  {computedAmount !== null ? formatCurrency(computedAmount) : '₹0'}
                </Text>
              </View>
              {formulaPreview ? (
                <Text style={styles.formulaPreview}>{formulaPreview}</Text>
              ) : (
                <Text style={styles.formulaPlaceholder}>
                  Enter quantity and rate to calculate total
                </Text>
              )}
            </View>
          </View>
        )}
      </View>

      {/* SUPPLIER & OPTIONAL NOTES */}
      <View style={styles.section}>
        <FormField id="supplierName" label="Supplier / Shop (Optional)">
          <AutocompleteField
            ref={supplierInputRef}
            id="supplierName"
            placeholder="e.g. Sri Lakshmi Traders"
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
            leftIcon={<Store size={18} color={Colors.light.textMuted} />}
            editable={!saving}
          />
        </FormField>

        <OptionalDetails
          initiallyOpen={Boolean(notes.trim())}
          title="Notes (optional)"
        >
          <FormField id="notes" label="Notes" style={styles.lastField}>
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
      </View>

      <SuccessDialog
        visible={showSuccess}
        title={savedLocally ? 'Saved Locally' : isEdit ? 'Changes Saved' : 'Expense Saved'}
        message={
          savedLocally
            ? `"${savedTitle || 'Expense'}" has been saved offline and will sync automatically when connected.`
            : isEdit
              ? `"${savedTitle || 'Expense'}" has been updated.`
              : `"${savedTitle || 'Expense'}" has been recorded.`
        }
        buttonText="Done"
        onClose={handleSuccessClose}
      />

      <ErrorDialog
        visible={Boolean(errorDialogMessage)}
        message={errorDialogMessage || 'Something went wrong.'}
        onClose={() => {
          setErrorDialogMessage(null);
          setErrorKind(null);
        }}
        onRetry={errorKind === 'save' ? handleSave : undefined}
      />
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  siteBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.smd,
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.smd,
    marginBottom: Spacing.md,
  },
  siteBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  siteBannerTextWrap: {
    flex: 1,
  },
  siteBannerLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  siteBannerName: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  section: {
    ...UiStyles.card,
    marginBottom: Spacing.md,
  },
  lastField: {
    marginBottom: 0,
  },
  segmentedRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  modeChip: {
    flex: 1,
    minHeight: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.smd,
  },
  modeChipActive: {
    backgroundColor: Colors.light.brandBg,
    borderColor: Colors.light.brand,
  },
  modeChipText: {
    ...Typography.buttonCompact,
    color: Colors.light.textSecondary,
  },
  modeChipTextActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  qtyUnitRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  qtyCol: {
    flex: 1,
  },
  unitCol: {
    flex: 1,
  },
  calculatedBox: {
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.smd,
  },
  calculatedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  calculatedLabel: {
    ...Typography.formLabel,
    color: Colors.light.textSecondary,
  },
  calculatedValue: {
    ...Typography.financialLarge,
    color: Colors.light.brand,
  },
  formulaPreview: {
    ...Typography.caption,
    color: Colors.light.text,
    marginTop: Spacing.xs,
  },
  formulaPlaceholder: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    marginTop: Spacing.xs,
  },
  saveBtn: {
    flex: 2,
  },
});
