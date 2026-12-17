import React, { ComponentRef, useState, useRef, useCallback, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
} from 'react-native';
import { Redirect, router, useFocusEffect, usePathname, useNavigation } from 'expo-router';
import { safeGoBack, type StackNavigationLike } from '@/lib/navigationHistory';
import { TrendingUp, TrendingDown, IndianRupee, FileText } from 'lucide-react-native';

import {
  createCashTransaction,
  getCashTransactionById,
  updateCashTransaction,
  getTodayLocalDate,
  TransactionType,
} from '@/services/cashBook';
import { generateUUID, offlineQueue } from '@/services/offlineQueue';
import { networkStatus } from '@/services/networkStatus';
import { useAuth } from '@/providers/AuthProvider';

import { FormScreen } from '@/components/ui/FormScreen';
import { FormField } from '@/components/ui/FormField';
import { Button } from '@/components/ui/Button';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { DateField } from '@/components/ui/DateField';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { CashBookFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';

import {
  Colors,
  InputTokens,
  Spacing,
  Typography,
  Radius,
  Shadows,
  IconSizes,
} from '@/constants/theme';
import { toast, createMutationAttemptId } from '@/lib/toast';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

export interface CashTransactionFormProps {
  mode: 'create' | 'edit';
  transactionId?: string;
  siteId?: string;
  siteName?: string;
}

/**
 * Shared Add/Edit Cash Transaction form used by both standalone Cash Book
 * and Site Details -> Expenses & Cash Book.
 */
export function CashTransactionForm({
  mode,
  transactionId,
  siteId,
  siteName,
}: CashTransactionFormProps) {
  const isEdit = mode === 'edit';
  const pathname = usePathname();
  const navigation = useNavigation();
  const { userId } = useAuth();
  const activeUserIdRef = useRef(userId);
  const mountedRef = useRef(true);

  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [transactionType, setTransactionType] = useState<TransactionType>('INWARD');
  const [date, setDate] = useState(() => (isEdit ? '' : getTodayLocalDate()));
  const [particulars, setParticulars] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [initialDate] = useState(() => getTodayLocalDate());
  const [initialSnapshot, setInitialSnapshot] = useState<{
    transactionType: TransactionType;
    date: string;
    particulars: string;
    amountStr: string;
  } | null>(null);

  const [initialLoading, setInitialLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const savingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);
  const submittedCreateRef = useRef(false);
  const particularsRef = useRef<ComponentRef<typeof TextInput>>(null);
  const amountRef = useRef<ComponentRef<typeof TextInput>>(null);

  const handleDateChange = useCallback((d: Date, _formatted: string) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    setDate(`${y}-${m}-${day}`);
  }, []);

  const resetCreateForm = useCallback(() => {
    setTransactionType('INWARD');
    setDate(getTodayLocalDate());
    setParticulars('');
    setAmountStr('');
    setErrors({});
    setSaveError(null);
    pendingCreateIdRef.current = null;
    submittedCreateRef.current = false;
  }, []);

  const loadTransaction = useCallback(() => {
    if (!isEdit || !transactionId) return;
    let isActive = true;
    setInitialLoading(true);
    setLoadError(null);
    setErrors({});
    setSaveError(null);
    getCashTransactionById(transactionId)
      .then((txn) => {
        if (!isActive) return;
        if (!txn) {
          setLoadError('Transaction not found.');
          return;
        }
        const amtStr = String(txn.amount);
        setTransactionType(txn.transaction_type);
        setDate(txn.transaction_date);
        setParticulars(txn.particulars);
        setAmountStr(amtStr);
        setInitialSnapshot({
          transactionType: txn.transaction_type,
          date: txn.transaction_date,
          particulars: txn.particulars.trim(),
          amountStr: amtStr.trim(),
        });
      })
      .catch((err) => {
        if (!isActive) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load transaction.');
      })
      .finally(() => {
        if (isActive) setInitialLoading(false);
      });
    return () => {
      isActive = false;
    };
  }, [isEdit, transactionId]);

  useFocusEffect(
    useCallback(() => {
      if (isEdit) {
        return loadTransaction();
      }
      resetCreateForm();
      return undefined;
    }, [isEdit, loadTransaction, resetCreateForm]),
  );

  const parsedAmount = Number(amountStr.replace(/[₹,\s]/g, ''));
  const isFormValid =
    date.trim().length >= 10 &&
    particulars.trim().length > 0 &&
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0;

  const hasUnsavedChanges = useMemo(() => {
    if (isEdit) {
      if (!initialSnapshot) return false;
      return (
        transactionType !== initialSnapshot.transactionType ||
        date !== initialSnapshot.date ||
        particulars.trim() !== initialSnapshot.particulars ||
        amountStr.trim() !== initialSnapshot.amountStr
      );
    }
    return Boolean(
      particulars.trim() ||
        amountStr.trim() ||
        transactionType !== 'INWARD' ||
        date !== initialDate,
    );
  }, [isEdit, initialSnapshot, transactionType, date, particulars, amountStr, initialDate]);

  const { confirmDiscard, allowNextNavigation, resetNavigationGuard } = useUnsavedChangesGuard({
    hasUnsavedChanges,
    isSubmitting: saving,
  });

  useFocusEffect(
    useCallback(() => {
      resetNavigationGuard();
    }, [resetNavigationGuard]),
  );

  const handleCancel = useCallback(() => {
    confirmDiscard(() =>
      safeGoBack(router, pathname, '/(app)/cash-book', navigation as unknown as StackNavigationLike),
    );
  }, [confirmDiscard, pathname, navigation]);

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};
    if (!date || date.trim().length < 10) {
      newErrors.date = 'Please enter a valid date.';
    }
    if (!particulars.trim()) {
      newErrors.particulars = 'Particulars are required.';
    }
    const amt = Number(amountStr.replace(/[₹,\s]/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) {
      newErrors.amount = 'Enter a valid amount greater than zero.';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSave = async () => {
    if (savingRef.current || saving) return;
    if (!isEdit && submittedCreateRef.current) return;
    if (!validate()) return;
    if (!isEdit && !siteId) return;
    if (isEdit && !transactionId) return;

    const amt = Number(amountStr.replace(/[₹,\s]/g, ''));
    const trimmedParticulars = particulars.trim();
    const startUserId = activeUserIdRef.current;
    const isInward = transactionType === 'INWARD';
    const attemptId = createMutationAttemptId(isEdit ? 'cash-edit' : 'cash-create');

    if (!isEdit && !pendingCreateIdRef.current) {
      pendingCreateIdRef.current = generateUUID();
    }

    savingRef.current = true;
    setSaving(true);
    setSaveError(null);

    try {
      if (isEdit && transactionId) {
        const updated = await updateCashTransaction(transactionId, {
          transaction_type: transactionType,
          transaction_date: date,
          particulars: trimmedParticulars,
          amount: amt,
        });
        if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
        const isOfflineSave =
          offlineQueue.consumeEnqueuedOffline(updated.id) ||
          !networkStatus.getNetworkState().isConnected;
        toast.success(
          isOfflineSave ? 'Saved locally' : 'Transaction Updated',
          isOfflineSave
            ? 'Changes will sync when online.'
            : `₹${amt.toLocaleString('en-IN')} • ${trimmedParticulars}`,
          undefined,
          attemptId,
        );
      } else if (siteId) {
        const created = await createCashTransaction({
          id: pendingCreateIdRef.current!,
          site_id: siteId,
          transaction_type: transactionType,
          transaction_date: date,
          particulars: trimmedParticulars,
          amount: amt,
        });
        if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
        submittedCreateRef.current = true;
        const isOfflineSave =
          offlineQueue.consumeEnqueuedOffline(created.id) ||
          !networkStatus.getNetworkState().isConnected;
        toast.success(
          isOfflineSave
            ? 'Saved locally'
            : isInward
              ? 'Inward Cash Recorded'
              : 'Outward Cash Recorded',
          isOfflineSave
            ? 'Cash transaction will sync when online.'
            : `₹${amt.toLocaleString('en-IN')} • ${trimmedParticulars}`,
          undefined,
          attemptId,
        );
        resetCreateForm();
        submittedCreateRef.current = true;
      }
      allowNextNavigation();
      safeGoBack(router, pathname, '/(app)/cash-book', navigation as unknown as StackNavigationLike);
    } catch (err) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      setSaveError(
        err instanceof Error
          ? err.message
          : isEdit
            ? 'Failed to update transaction.'
            : 'Failed to save transaction.',
      );
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  if (!isEdit && !siteId) return <Redirect href="/(app)/sites" />;

  if (isEdit && initialLoading) {
    return (
      <FormScreen
        title="Edit Transaction"
        subtitle="Loading transaction..."
        showBack
        fallback="/(app)/cash-book"
      >
        <CashBookFormSkeleton />
      </FormScreen>
    );
  }

  if (isEdit && loadError) {
    return (
      <FormScreen title="Edit Transaction" showBack fallback="/(app)/cash-book">
        <View style={styles.errorWrap}>
          <ErrorState
            title="Could not load transaction"
            message={loadError}
            onRetry={loadTransaction}
          />
        </View>
      </FormScreen>
    );
  }

  const isInward = transactionType === 'INWARD';

  return (
    <>
      <FormScreen
        title={isEdit ? 'Edit Transaction' : 'Add Transaction'}
        subtitle={isEdit ? 'Update cash entry' : siteName || 'Cash Book'}
        showBack
        onBack={handleCancel}
        fallback="/(app)/cash-book"
        bottomBar={
          <BottomActionBar>
            <Button
              title="Cancel"
              onPress={handleCancel}
              variant="secondary"
              disabled={saving}
              style={{ flex: 1 }}
            />
            <Button
              title={isEdit ? 'Update Transaction' : 'Save Transaction'}
              onPress={() => void handleSave()}
              variant="primary"
              loading={saving}
              disabled={!isFormValid || saving}
              style={{ flex: 2 }}
            />
          </BottomActionBar>
        }
      >
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Transaction Type</Text>
          <View style={styles.typeRow}>
            <Pressable
              style={[styles.typeBtn, isInward && styles.typeBtnInwardActive]}
              onPress={() => setTransactionType('INWARD')}
              accessibilityRole="radio"
              accessibilityState={{ checked: isInward }}
            >
              <TrendingUp
                size={IconSizes.md}
                color={isInward ? Colors.light.success : Colors.light.textSecondary}
                strokeWidth={2}
              />
              <View>
                <Text style={[styles.typeBtnLabel, isInward && styles.typeLabelInward]}>
                  INWARD
                </Text>
                <Text style={styles.typeBtnSubLabel}>Money received</Text>
              </View>
            </Pressable>

            <Pressable
              style={[styles.typeBtn, !isInward && styles.typeBtnOutwardActive]}
              onPress={() => setTransactionType('OUTWARD')}
              accessibilityRole="radio"
              accessibilityState={{ checked: !isInward }}
            >
              <TrendingDown
                size={IconSizes.md}
                color={!isInward ? Colors.light.error : Colors.light.textSecondary}
                strokeWidth={2}
              />
              <View>
                <Text style={[styles.typeBtnLabel, !isInward && styles.typeLabelOutward]}>
                  OUTWARD
                </Text>
                <Text style={styles.typeBtnSubLabel}>Money spent</Text>
              </View>
            </Pressable>
          </View>
        </View>

        <FormField label="Date" error={errors.date} required>
          <DateField
            value={date}
            onChange={handleDateChange}
            placeholder="DD/MM/YYYY"
            error={Boolean(errors.date)}
          />
        </FormField>

        <FormField
          label="Particulars"
          error={errors.particulars}
          required
          helperText="Enter a description, e.g. 'Advance', 'Cement - 30 bags', 'JCB earth work'"
        >
          <View style={[styles.textAreaContainer, errors.particulars ? styles.fieldError : null]}>
            <FileText
              size={IconSizes.sm}
              color={Colors.light.textSecondary}
              strokeWidth={2}
              style={styles.textAreaIcon}
            />
            <TextInput
              ref={particularsRef}
              style={styles.textArea}
              value={particulars}
              onChangeText={(t) => {
                setParticulars(t);
                setErrors((e) => ({ ...e, particulars: '' }));
              }}
              placeholder="e.g. Advance, Cement - 30 bags, JCB earth work"
              placeholderTextColor={Colors.light.textMuted}
              multiline
              numberOfLines={2}
              returnKeyType="next"
              onSubmitEditing={() => amountRef.current?.focus()}
              blurOnSubmit={false}
              accessibilityLabel="Particulars"
            />
          </View>
        </FormField>

        <FormField label="Amount (₹)" error={errors.amount} required>
          <View style={[styles.amountContainer, errors.amount ? styles.fieldError : null]}>
            <View style={styles.amountPrefix}>
              <IndianRupee
                size={IconSizes.sm}
                color={isInward ? Colors.light.success : Colors.light.error}
                strokeWidth={2}
              />
            </View>
            <TextInput
              ref={amountRef}
              style={styles.amountInput}
              value={amountStr}
              onChangeText={(t) => {
                setAmountStr(t);
                setErrors((e) => ({ ...e, amount: '' }));
              }}
              placeholder="0"
              placeholderTextColor={Colors.light.textMuted}
              keyboardType="numeric"
              returnKeyType="done"
              accessibilityLabel="Amount"
            />
          </View>
        </FormField>

        {Boolean(
          particulars.trim() && amountStr && Number(amountStr.replace(/[₹,\s]/g, '')) > 0,
        ) && (
          <View style={[styles.preview, isInward ? styles.previewInward : styles.previewOutward]}>
            <Text style={styles.previewLabel}>Transaction Preview</Text>
            <Text style={styles.previewParticulars}>{particulars.trim()}</Text>
            <Text
              style={[
                styles.previewAmount,
                isInward ? styles.previewAmountInward : styles.previewAmountOutward,
              ]}
            >
              {isInward ? '+ ₹' : '− ₹'}
              {Number(amountStr.replace(/[₹,\s]/g, '')).toLocaleString('en-IN')}
            </Text>
          </View>
        )}
      </FormScreen>

      <ErrorDialog
        visible={Boolean(saveError)}
        message={saveError || 'Failed to save transaction.'}
        onClose={() => setSaveError(null)}
        onRetry={() => void handleSave()}
      />
    </>
  );
}

const styles = StyleSheet.create({
  errorWrap: {
    flex: 1,
    padding: Spacing.xl,
    justifyContent: 'center',
  },
  section: {
    gap: Spacing.sm,
  },
  sectionLabel: {
    ...Typography.formLabel,
    color: Colors.light.text,
  },
  typeRow: {
    flexDirection: 'row',
    gap: Spacing.smd,
  },
  typeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    ...Shadows.sm,
  },
  typeBtnInwardActive: {
    borderColor: Colors.light.success,
    backgroundColor: Colors.light.successBg,
  },
  typeBtnOutwardActive: {
    borderColor: Colors.light.error,
    backgroundColor: Colors.light.errorBg,
  },
  typeBtnLabel: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  typeLabelInward: {
    color: Colors.light.success,
  },
  typeLabelOutward: {
    color: Colors.light.error,
  },
  typeBtnSubLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  textAreaContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: InputTokens.borderRadius,
    paddingHorizontal: InputTokens.paddingHorizontal,
    paddingVertical: Spacing.sm,
    minHeight: InputTokens.multilineMinHeight,
  },
  textAreaIcon: {
    marginTop: 4,
    marginRight: Spacing.sm,
  },
  textArea: {
    flex: 1,
    ...Typography.body,
    color: Colors.light.text,
    textAlignVertical: 'top',
  },
  amountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: InputTokens.borderRadius,
    minHeight: InputTokens.minHeight,
    overflow: 'hidden',
  },
  amountPrefix: {
    paddingHorizontal: Spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: 1,
    borderRightColor: Colors.light.borderSubtle,
    minHeight: InputTokens.minHeight,
  },
  amountInput: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    ...Typography.sectionTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  fieldError: {
    borderColor: Colors.light.error,
  },
  preview: {
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.xs,
  },
  previewInward: {
    backgroundColor: Colors.light.successBg,
    borderColor: Colors.light.success,
  },
  previewOutward: {
    backgroundColor: Colors.light.errorBg,
    borderColor: Colors.light.error,
  },
  previewLabel: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textSecondary,
    textTransform: 'uppercase',
  },
  previewParticulars: {
    ...Typography.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  previewAmount: {
    ...Typography.financialLarge,
    fontWeight: '700',
  },
  previewAmountInward: {
    color: Colors.light.success,
  },
  previewAmountOutward: {
    color: Colors.light.error,
  },
});
