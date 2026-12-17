import React, { ComponentRef, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, TextInput, Keyboard } from 'react-native';
import { router, usePathname, useNavigation } from 'expo-router';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Check,
  IndianRupee,
  User,
} from 'lucide-react-native';

import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { UiStyles } from '@/constants/uiStyles';
import { safeGoBack, type StackNavigationLike } from '@/lib/navigationHistory';
import { parseSafeDate } from '@/lib/dateUtils';
import {
  buildSitePaymentInput,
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

export interface SitePaymentFormProps {
  mode: 'create' | 'edit';
  entryKind?: SitePaymentKind;
  siteId?: string;
  siteName?: string;
  entryId?: string;
  fallbackPath?: string;
  onSuccess?: (item: UnifiedLedgerItem) => void;
}

export function SitePaymentForm({
  mode,
  entryKind: initialEntryKind,
  siteId: initialSiteId,
  siteName: initialSiteName,
  entryId,
  fallbackPath,
  onSuccess,
}: SitePaymentFormProps) {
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

  const amountInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const partyInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const savingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);
  const submittedCreateRef = useRef(false);

  const effectiveSiteId = (siteId || (!isEdit ? initialSiteId : '') || '').trim();
  const isPaymentIn = entryKind === 'payment_in';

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

  const partySuggestions = useMemo(
    () => getSuggestions('supplier', partyName),
    [getSuggestions, partyName],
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
        const loadedNotes = data.notes ?? '';

        setEntryKind(loadedKind);
        setSiteId(data.site_id);
        if (data.sites?.name) {
          setResolvedSiteName(data.sites.name);
        }
        setPaymentDate(resolvedDate);
        setDescription(data.title ?? '');
        setAmount(loadedAmount);
        setPartyName(loadedParty);
        setNotes(loadedNotes);

        setInitialSnapshot({
          siteId: data.site_id,
          entryKind: loadedKind,
          date: toLocalYmd(resolvedDate),
          description: (data.title ?? '').trim(),
          amount: loadedAmount.trim(),
          partyName: loadedParty.trim(),
          notes: loadedNotes.trim(),
        });
      } catch (err) {
        if (!isMounted) return;
        setErrorKind('load');
        setErrorDialogMessage(
          err instanceof Error ? err.message : 'Failed to load payment details.',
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

  const currentFormState: SitePaymentFormState = useMemo(
    () => ({
      siteId: effectiveSiteId,
      entryKind,
      date: toLocalYmd(paymentDate),
      description,
      amount,
      partyName,
      notes,
    }),
    [effectiveSiteId, entryKind, paymentDate, description, amount, partyName, notes],
  );

  const isFormValid = useMemo(
    () => validateSitePaymentForm(currentFormState).valid,
    [currentFormState],
  );

  const hasChanges = useMemo(() => {
    if (!isEdit) return true;
    if (!initialSnapshot) return false;
    return (
      currentFormState.date !== initialSnapshot.date ||
      currentFormState.description.trim() !== initialSnapshot.description ||
      currentFormState.amount.trim() !== initialSnapshot.amount ||
      currentFormState.partyName.trim() !== initialSnapshot.partyName ||
      currentFormState.notes.trim() !== initialSnapshot.notes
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
            ? 'Failed to update payment.'
            : 'Failed to save payment.',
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

  const kindLabel = isPaymentIn ? 'Payment In' : 'Payment Out';

  if (isLoadingInitial) {
    return (
      <FormScreen
        title={`Edit ${kindLabel}`}
        subtitle="Loading payment details..."
        showBack
        fallback={fallbackRoute}
      >
        <ExpenseFormSkeleton />
      </FormScreen>
    );
  }

  if (isEdit && (notFound || invalidKindMessage)) {
    return (
      <FormScreen
        title={invalidKindMessage ? 'Invalid Entry Type' : 'Payment Not Found'}
        subtitle={
          invalidKindMessage
            ? 'Use the expense editor for expense records.'
            : 'This payment record is no longer available.'
        }
        showBack
        fallback={fallbackRoute}
      >
        <EmptyState
          title={invalidKindMessage ? 'Cannot edit as payment' : 'Payment not found'}
          description={
            invalidKindMessage ?? 'It may have been deleted or belongs to a removed site.'
          }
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
      title={isEdit ? `Edit ${kindLabel}` : kindLabel}
      subtitle={
        isPaymentIn
          ? 'Record money received for this site.'
          : 'Record non-expense money paid out from this site.'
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
            title={isEdit ? 'Save Changes' : `Save ${kindLabel}`}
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
      {/* PAYMENT DIRECTION BADGE */}
      <View
        style={[
          styles.directionBanner,
          isPaymentIn ? styles.directionInBanner : styles.directionOutBanner,
        ]}
      >
        <View
          style={[
            styles.directionIcon,
            { backgroundColor: isPaymentIn ? Colors.light.successBg : Colors.light.errorBg },
          ]}
        >
          {isPaymentIn ? (
            <ArrowDownLeft size={18} color={Colors.light.success} strokeWidth={2.2} />
          ) : (
            <ArrowUpRight size={18} color={Colors.light.error} strokeWidth={2.2} />
          )}
        </View>
        <View style={styles.directionTextWrap}>
          <Text
            style={[
              styles.directionTitle,
              { color: isPaymentIn ? Colors.light.success : Colors.light.error },
            ]}
          >
            {kindLabel}
          </Text>
          <Text style={styles.directionHint}>
            {isPaymentIn
              ? 'Increases Total In and Balance without adding expense cost.'
              : 'Increases Total Out and decreases Balance without duplicating expenses.'}
          </Text>
        </View>
      </View>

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

      {/* CORE PAYMENT DETAILS */}
      <View style={styles.section}>
        <FormField id="date" label="Date" required error={errors.date}>
          <DateField
            value={paymentDate}
            onChange={(d) => {
              setPaymentDate(d);
              if (errors.date) setErrors((prev) => ({ ...prev, date: '' }));
            }}
            error={errors.date}
          />
        </FormField>

        <FormField id="description" label="Description" required error={errors.description}>
          <AutocompleteField
            id="description"
            placeholder={
              isPaymentIn
                ? 'e.g. Client Advance, Owner Deposit'
                : 'e.g. Owner Transfer, Cash Withdrawal'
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
            returnKeyType="next"
            nextFieldRef={amountInputRef}
            error={errors.description}
            editable={!saving}
          />
        </FormField>

        <FormField id="amount" label="Amount" required error={errors.amount} style={styles.lastField}>
          <TextField
            ref={amountInputRef}
            id="amount"
            placeholder="0"
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={(v) => {
              setAmount(v);
              if (errors.amount) setErrors((prev) => ({ ...prev, amount: '' }));
            }}
            leftIcon={<IndianRupee size={18} color={Colors.light.textMuted} />}
            error={errors.amount}
            editable={!saving}
            returnKeyType="next"
            nextFieldRef={partyInputRef}
          />
        </FormField>
      </View>

      {/* OPTIONAL PARTY & NOTES */}
      <View style={styles.section}>
        <FormField id="partyName" label="Party / Person Name (Optional)">
          <AutocompleteField
            ref={partyInputRef}
            id="partyName"
            placeholder={isPaymentIn ? 'e.g. Client Name, Rajesh' : 'e.g. Contractor, Rajesh'}
            value={partyName}
            suggestions={partySuggestions}
            loadingSuggestions={suggestionsLoading || searchingField === 'supplier'}
            isOffline={isOffline}
            onChangeText={(v) => {
              setPartyName(v);
              scheduleRemoteSearch('supplier', v);
            }}
            onSelectSuggestion={(selected) => {
              setPartyName(selected);
            }}
            leftIcon={<User size={18} color={Colors.light.textMuted} />}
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
              placeholder="Add any extra reference or payment details..."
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
        title={savedLocally ? 'Saved Locally' : isEdit ? 'Changes Saved' : `${kindLabel} Saved`}
        message={
          savedLocally
            ? `"${savedTitle || kindLabel}" has been saved offline and will sync automatically when connected.`
            : isEdit
              ? `"${savedTitle || kindLabel}" has been updated.`
              : `"${savedTitle || kindLabel}" has been recorded.`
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
  directionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.smd,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.smd,
    marginBottom: Spacing.md,
  },
  directionInBanner: {
    backgroundColor: Colors.light.successBg,
    borderColor: Colors.light.success,
  },
  directionOutBanner: {
    backgroundColor: Colors.light.errorBg,
    borderColor: Colors.light.error,
  },
  directionIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  directionTextWrap: {
    flex: 1,
    gap: 2,
  },
  directionTitle: {
    ...Typography.cardTitle,
  },
  directionHint: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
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
  saveBtn: {
    flex: 2,
  },
});
