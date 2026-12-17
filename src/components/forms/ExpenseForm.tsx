import React, { ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, TextInput, View } from 'react-native';
import { router, useNavigation, usePathname } from 'expo-router';
import { safeGoBack, type StackNavigationLike } from '@/lib/navigationHistory';
import { Building2, Check, IndianRupee, User } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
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


// Shared UI Architecture
import { FormScreen } from '@/components/ui/FormScreen';
import { ExpenseFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
import { SelectField, SelectOption } from '@/components/ui/SelectField';
import { DateField } from '@/components/ui/DateField';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { Button } from '@/components/ui/Button';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

import {
  ExpenseCategory,
  PaymentStatus,
  EXPENSE_CATEGORIES,
  PAYMENT_STATUSES,
  normalizeExpenseCategory,
} from '@/lib/constants/expenses';
import { parseSafeDate } from '@/lib/dateUtils';

export interface ExpenseFormProps {
  mode: 'create' | 'edit';
  expenseId?: string;
  lockSite?: boolean;
  initialData?: Partial<ExpenseInsert>;
  onSuccess?: (expense: ExpenseWithSite) => void;
}

export function ExpenseForm({
  mode,
  expenseId,
  lockSite = false,
  initialData,
  onSuccess,
}: ExpenseFormProps) {
  const theme = useTheme();
  const isEdit = mode === 'edit';
  const { isOffline } = useNetworkStatus();

  const [title, setTitle] = useState(initialData?.title ?? '');
  const [amount, setAmount] = useState(
    initialData?.amount !== undefined ? String(initialData.amount) : ''
  );
  const [category, setCategory] = useState<ExpenseCategory>(() =>
    normalizeExpenseCategory(initialData?.category)
  );
  const [siteId, setSiteId] = useState<string>(initialData?.site_id ?? '');
  const [vendor, setVendor] = useState(initialData?.vendor ?? '');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(
    (initialData?.payment_status as PaymentStatus) ?? 'Paid'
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
  const formatYmd = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const [initialSnapshot, setInitialSnapshot] = useState(() => {
    if (!isEdit || !initialData) return null;
    const initDate = initialData.expense_date ? parseSafeDate(initialData.expense_date) ?? new Date() : new Date();
    return {
      title: (initialData.title ?? '').trim(),
      amount: initialData.amount !== undefined ? String(initialData.amount).trim() : '',
      category: normalizeExpenseCategory(initialData.category),
      siteId: initialData.site_id ?? '',
      vendor: (initialData.vendor ?? '').trim(),
      paymentStatus: (initialData.payment_status as PaymentStatus) ?? 'Paid',
      reference: (initialData.reference ?? '').trim(),
      expenseDate: formatYmd(initDate),
      notes: (initialData.notes ?? '').trim(),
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

  const { rawSites, loading: sitesLoading } = useSites();

  // Input refs for focus chaining
  const amountInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const vendorInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const referenceInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const notesInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const savingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);
  const submittedCreateRef = useRef(false);

  useEffect(() => {
    if (initialData?.site_id) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSiteId(initialData.site_id);
    }
  }, [initialData?.site_id]);

  // New entries stay assigned to the site they were opened from.
  const effectiveSiteId = isEdit ? siteId : (initialData?.site_id || '');

  // Fetch initial expense data if editing and not provided
  useEffect(() => {
    if (isEdit && expenseId && !initialData) {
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
          if (data) {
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
              title: data.title.trim(),
              amount: loadedAmount.trim(),
              category: loadedCategory,
              siteId: data.site_id,
              vendor: loadedVendor.trim(),
              paymentStatus: loadedPaymentStatus,
              reference: loadedReference.trim(),
              expenseDate: formatYmd(parsedDate ?? new Date()),
              notes: loadedNotes.trim(),
            });
          }
        } catch (err) {
          console.error('[ExpenseForm] Load error:', err);
          if (isMounted) {
            setErrorKind('load');
            setErrorDialogMessage('Failed to load expense details.');
          }
        } finally {
          if (isMounted) {
            setIsLoadingInitial(false);
          }
        }
      })();

      return () => {
        isMounted = false;
      };
    }
  }, [isEdit, expenseId, initialData]);

  const siteOptions: SelectOption[] = useMemo(
    () =>
      rawSites
        .filter((s) => (isEdit ? s.status !== 'Completed' || s.id === effectiveSiteId : s.status !== 'Completed'))
        .map((s) => ({ label: s.name, value: s.id, sublabel: s.location })),
    [rawSites, isEdit, effectiveSiteId]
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

  const handleSave = useCallback(async () => {
    if (savingRef.current || saving || (!isEdit && submittedCreateRef.current) || !validate()) return;

    savingRef.current = true;
    setSaving(true);
    const expenseTitle = title.trim();
    // Use local Date formatting to avoid timezone shift
    const dateStr = `${expenseDate.getFullYear()}-${String(expenseDate.getMonth() + 1).padStart(2, '0')}-${String(expenseDate.getDate()).padStart(2, '0')}`;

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
      savingRef.current = false;
      setSaving(false);
      setSavedLocally(offlineQueue.consumeEnqueuedOffline(result.id) || isOffline);
      setSavedExpenseTitle(expenseTitle);
      setShowSuccess(true);
      if (onSuccess) {
        onSuccess(result);
      }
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

  const isFormValid = title.trim().length > 0 && amount.trim().length > 0 && Boolean(effectiveSiteId) && Number.isFinite(Number(amount)) && Number(amount) > 0;

  const hasChanges = useMemo(() => {
    if (!isEdit) return true;
    if (!initialSnapshot) return false;
    return (
      title.trim() !== initialSnapshot.title ||
      amount.trim() !== initialSnapshot.amount ||
      category !== initialSnapshot.category ||
      effectiveSiteId !== initialSnapshot.siteId ||
      vendor.trim() !== initialSnapshot.vendor ||
      paymentStatus !== initialSnapshot.paymentStatus ||
      reference.trim() !== initialSnapshot.reference ||
      formatYmd(expenseDate) !== initialSnapshot.expenseDate ||
      notes.trim() !== initialSnapshot.notes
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

  const hasUnsavedChanges = isEdit
    ? hasChanges
    : Boolean(
        title.trim() ||
          amount.trim() ||
          vendor.trim() ||
          reference.trim() ||
          notes.trim()
      );

  const { confirmDiscard, allowNextNavigation } = useUnsavedChangesGuard({
    hasUnsavedChanges: hasUnsavedChanges && !showSuccess,
    isSubmitting: saving,
  });

  const pathname = usePathname();
  const navigation = useNavigation();

  const handleSuccessClose = useCallback(() => {
    allowNextNavigation();
    setShowSuccess(false);
    safeGoBack(router, pathname, '/(app)/expenses', navigation as unknown as StackNavigationLike);
  }, [allowNextNavigation, pathname, navigation]);

  const handleCancel = useCallback(() => {
    confirmDiscard(() =>
      safeGoBack(router, pathname, '/(app)/expenses', navigation as unknown as StackNavigationLike),
    );
  }, [confirmDiscard, pathname, navigation]);

  if (isLoadingInitial) {
    return (
      <FormScreen
        title="Edit Expense"
        subtitle="Update the expense details."
        showBack
        fallback="/(app)/expenses"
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
        fallback="/(app)/expenses"
      >
        <EmptyState
          title="Expense not found"
          description="It may have been deleted or belongs to a removed site."
          actionLabel="Go Back"
          onAction={() =>
            safeGoBack(router, pathname, '/(app)/expenses', navigation as unknown as StackNavigationLike)
          }
        />
      </FormScreen>
    );
  }

  return (
    <FormScreen
      title={isEdit ? 'Edit Expense' : 'Add Expense'}
      subtitle={
        isEdit
          ? 'Update the expense details.'
          : 'Choose a site and record what you spent.'
      }
      showBack
      onBack={handleCancel}
      fallback="/(app)/expenses"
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
            icon={<Check size={18} color={theme.onPrimary} />}
            onPress={handleSave}
            loading={saving}
            disabled={!isFormValid || !hasChanges || saving || (!isEdit && showSuccess)}
            className="flex-2"
          />
        </BottomActionBar>
      }
    >
      {/* EXPENSE DETAILS */}
      <View className="bg-surface rounded-card p-card border border-border-subtle shadow-sm mb-md">
        <FormField id="title" label="Expense Title" required error={errors.title}>
          <TextField
            id="title"
            placeholder="What is this expense for?"
            value={title}
            onChangeText={(v) => {
              setTitle(v);
              if (errors.title) setErrors((e) => ({ ...e, title: '' }));
            }}
            returnKeyType="next"
            nextFieldRef={amountInputRef}
            error={errors.title}
            editable={!saving}
          />
        </FormField>

        <FormField id="amount" label="Amount (₹)" required error={errors.amount}>
          <TextField
            ref={amountInputRef}
            id="amount"
            placeholder="0.00"
            keyboardType="numeric"
            value={amount}
            onChangeText={(v) => {
              setAmount(v);
              if (errors.amount) setErrors((e) => ({ ...e, amount: '' }));
            }}
            leftIcon={<IndianRupee size={18} color={theme.textMuted} />}
            error={errors.amount}
            editable={!saving}
          />
        </FormField>

        <FormField label="Category" required className="mb-0">
          <SelectField value={category} options={EXPENSE_CATEGORIES.map(c => ({ label: c, value: c }))} onChange={value => setCategory(value as ExpenseCategory)} placeholder="Select category" />
        </FormField>
      </View>

      {/* SITE SELECTION */}
      <View className="bg-surface rounded-card p-card border border-border-subtle shadow-sm mb-md">
        <FormField id="site" label="Assigned Site" required error={errors.site} className="mb-0">
          {(!isEdit || lockSite) ? <TextField
            value={siteOptions.find(option => option.value === effectiveSiteId)?.label || (sitesLoading ? 'Loading site...' : 'Selected site')}
            editable={false}
            leftIcon={<Building2 size={18} color={theme.textMuted} />}
          /> : <SelectField
            value={effectiveSiteId}
            options={siteOptions}
            onChange={(v) => {
              setSiteId(v);
              if (errors.site) setErrors((e) => ({ ...e, site: '' }));
            }}
            placeholder={sitesLoading ? 'Loading sites...' : 'Select a site'}
            leftIcon={<Building2 size={18} color={theme.textMuted} />}
            error={errors.site}
          />}
        </FormField>
      </View>

      {/* STATUS AND DATE */}
      <View className="bg-surface rounded-card p-card border border-border-subtle shadow-sm mb-md">
        <FormField label="Payment Status">
          <View className="flex-row gap-smd">
            {PAYMENT_STATUSES.map((s) => (
              <Pressable
                key={s}
                className={cn(
                  'flex-1 px-mdl py-2.5 rounded-xl border items-center',
                  paymentStatus === s
                    ? s === 'Paid'
                      ? 'bg-success-bg border-success'
                      : 'bg-error-bg border-error'
                    : 'bg-surface border-surface-muted'
                )}
                onPress={() => setPaymentStatus(s)}
                disabled={saving}
              >
                <Text
                  variant="default"
                  className={cn(
                    'text-button',
                    paymentStatus === s
                      ? s === 'Paid'
                        ? 'text-success'
                        : 'text-error'
                      : 'text-foreground-secondary'
                  )}
                >
                  {s}
                </Text>
              </Pressable>
            ))}
          </View>
        </FormField>

        <FormField id="expense_date" label="Expense Date" required className="mb-0">
          <DateField
            value={expenseDate}
            onChange={(d) => setExpenseDate(d)}
          />
        </FormField>
      </View>

      <OptionalDetails initiallyOpen={isEdit || Boolean(vendor || reference || notes)}>
        <FormField id="vendor" label="Vendor (Optional)">
          <TextField
            ref={vendorInputRef}
            id="vendor"
            placeholder="Who was paid?"
            value={vendor}
            onChangeText={setVendor}
            leftIcon={<User size={18} color={theme.textMuted} />}
            returnKeyType="next"
            nextFieldRef={referenceInputRef}
            editable={!saving}
          />
        </FormField>

        <FormField id="reference" label="Reference / Bill Number">
          <TextField
            ref={referenceInputRef}
            id="reference"
            placeholder="Invoice or receipt number"
            value={reference}
            onChangeText={setReference}
            returnKeyType="next"
            nextFieldRef={notesInputRef}
            editable={!saving}
          />
        </FormField>
        {/* NOTES */}
        <View className="bg-surface rounded-card p-card border border-border-subtle shadow-sm mb-md">
          <FormField id="notes" label="Notes" className="mb-0">
            <TextField
              ref={notesInputRef}
              id="notes"
              placeholder="Add any additional details or invoice info..."
              multiline
              numberOfLines={4}
              value={notes}
              onChangeText={setNotes}
              editable={!saving}
            />
          </FormField>
        </View>
      </OptionalDetails>

      {/* Success Dialog */}
      <SuccessDialog
        visible={showSuccess}
        title={savedLocally ? 'Saved Locally' : isEdit ? 'Changes Saved' : 'Expense Added'}
        message={
          savedLocally
            ? `"${savedExpenseTitle || 'Expense'}" has been saved to this device and will sync automatically once an internet connection is available.`
            : isEdit
            ? `"${savedExpenseTitle || 'Expense'}" has been updated.`
            : `"${savedExpenseTitle || 'Expense'}" has been successfully recorded.`
        }
        buttonText="Done"
        onClose={handleSuccessClose}
      />

      {/* Error Dialog */}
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
