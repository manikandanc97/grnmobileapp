import React, { useState, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TrendingUp, TrendingDown, IndianRupee, FileText } from 'lucide-react-native';

import {
  getCashTransactionById,
  updateCashTransaction,
  TransactionType,
} from '@/services/cashBook';

import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { FormField } from '@/components/ui/FormField';
import { Button } from '@/components/ui/Button';
import { DateField } from '@/components/ui/DateField';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { CashBookFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';

import { Colors, Spacing, Typography, Radius, Shadows, IconSizes } from '@/constants/theme';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

export default function EditCashTransactionScreen() {
  const { id } = useLocalSearchParams<{ id: string; siteId: string }>();
  const insets = useSafeAreaInsets();

  const [transactionType, setTransactionType] = useState<TransactionType>('INWARD');
  const [date, setDate] = useState('');
  const [particulars, setParticulars] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [initialSnapshot, setInitialSnapshot] = useState<{
    transactionType: TransactionType;
    date: string;
    particulars: string;
    amountStr: string;
  } | null>(null);

  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const savingRef = useRef(false);

  const amountRef = useRef<TextInput>(null);

  // DateField returns Date object; convert to YYYY-MM-DD to avoid UTC drift
  const handleDateChange = useCallback((d: Date, _formatted: string) => {
    const y = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    setDate(`${y}-${mo}-${day}`);
  }, []);

  // Load existing transaction whenever edit screen is focused
  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      let isActive = true;
      setInitialLoading(true);
      setLoadError(null);
      setErrors({});
      setSaveError(null);
      getCashTransactionById(id)
        .then((txn) => {
          if (!isActive) return;
          if (!txn) {
            setLoadError('Transaction not found.');
            return;
          }
          setTransactionType(txn.transaction_type);
          setDate(txn.transaction_date);
          setParticulars(txn.particulars);
          setAmountStr(String(txn.amount));
          setInitialSnapshot({
            transactionType: txn.transaction_type,
            date: txn.transaction_date,
            particulars: txn.particulars.trim(),
            amountStr: String(txn.amount),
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
    }, [id])
  );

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
    if (savingRef.current || saving || !validate() || !id) return;
    const amt = Number(amountStr.replace(/[₹,\s]/g, ''));
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      await updateCashTransaction(id, {
        transaction_type: transactionType,
        transaction_date: date,
        particulars: particulars.trim(),
        amount: amt,
      });
      allowNextNavigation();
      router.back();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to update transaction.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const isInward = transactionType === 'INWARD';

  const parsedAmount = Number(amountStr.replace(/[₹,\s]/g, ''));
  const isFormValid =
    date.trim().length >= 10 &&
    particulars.trim().length > 0 &&
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0;

  const hasChanges = useMemo(() => {
    if (!initialSnapshot) return false;
    return (
      transactionType !== initialSnapshot.transactionType ||
      date !== initialSnapshot.date ||
      particulars.trim() !== initialSnapshot.particulars ||
      amountStr.trim() !== initialSnapshot.amountStr
    );
  }, [initialSnapshot, transactionType, date, particulars, amountStr]);

  const { confirmDiscard, allowNextNavigation } = useUnsavedChangesGuard({
    hasUnsavedChanges: hasChanges,
    isSubmitting: saving,
  });

  const handleCancel = useCallback(() => {
    confirmDiscard(() => router.back());
  }, [confirmDiscard]);

  if (initialLoading) {
    return (
      <ScreenWrapper>
        <ScreenHeader title="Edit Transaction" subtitle="Cash Book" showBack onBack={handleCancel} />
        <CashBookFormSkeleton />
      </ScreenWrapper>
    );
  }

  if (loadError) {
    return (
      <ScreenWrapper>
        <ScreenHeader title="Edit Transaction" showBack />
        <View style={styles.errorContainer}>
          <ErrorState title="Not found" message={loadError} onRetry={() => router.back()} retryLabel="Go Back" />
        </View>
      </ScreenWrapper>
    );
  }

  return (
    <ScreenWrapper>
      <ScreenHeader title="Edit Transaction" subtitle="Cash Book" showBack onBack={handleCancel} />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: Math.max(insets.bottom, Spacing.lg) + Spacing.lg },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Transaction Type Selector */}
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
                  strokeWidth={2.2}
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
                  strokeWidth={2.2}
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

          {/* Date */}
          <FormField label="Date" error={errors.date} required>
            <DateField
              value={date}
              onChange={handleDateChange}
              placeholder="DD/MM/YYYY"
              error={Boolean(errors.date)}
            />
          </FormField>

          {/* Particulars */}
          <FormField
            label="Particulars"
            error={errors.particulars}
            required
            helperText="e.g. Advance, Cement - 30 bags, JCB earth work"
          >
            <View style={[styles.textAreaContainer, errors.particulars ? styles.fieldError : null]}>
              <FileText
                size={IconSizes.sm}
                color={Colors.light.textSecondary}
                style={styles.textAreaIcon}
              />
              <TextInput
                style={styles.textArea}
                value={particulars}
                onChangeText={(t) => {
                  setParticulars(t);
                  setErrors((e) => ({ ...e, particulars: '' }));
                }}
                placeholder="e.g. Advance A/C, Cement - 30 bags"
                placeholderTextColor={Colors.light.textMuted}
                multiline
                numberOfLines={2}
                returnKeyType="next"
                onSubmitEditing={() => amountRef.current?.focus()}
                blurOnSubmit={false}
              />
            </View>
          </FormField>

          {/* Amount */}
          <FormField label="Amount (₹)" error={errors.amount} required>
            <View style={[styles.amountContainer, errors.amount ? styles.fieldError : null]}>
              <View style={styles.amountPrefix}>
                <IndianRupee
                  size={IconSizes.sm}
                  color={isInward ? Colors.light.success : Colors.light.error}
                  strokeWidth={2.5}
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
              />
            </View>
          </FormField>

          {/* Actions */}
          <View style={styles.actionsRow}>
            <View style={styles.cancelBtn}>
              <Button
                title="Cancel"
                onPress={handleCancel}
                variant="secondary"
                disabled={saving}
              />
            </View>
            <View style={styles.saveBtn}>
              <Button
                title="Update Transaction"
                onPress={handleSave}
                variant="primary"
                loading={saving}
                disabled={!isFormValid || !hasChanges || saving}
              />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <ErrorDialog
        visible={Boolean(saveError)}
        message={saveError || 'Failed to update transaction.'}
        onClose={() => setSaveError(null)}
        onRetry={handleSave}
      />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
    gap: Spacing.lg,
  },
  errorContainer: {
    flex: 1,
    padding: Spacing.xl,
    justifyContent: 'center',
  },
  section: {
    gap: Spacing.sm,
  },
  sectionLabel: {
    ...Typography.label,
    color: Colors.light.textSecondary,
    textTransform: 'none',
    letterSpacing: 0.5,
  },
  typeRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  typeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 2,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceMuted,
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
    ...Typography.body,
    fontWeight: '700',
    color: Colors.light.textSecondary,
    letterSpacing: 0.3,
  },
  typeLabelInward: {
    color: Colors.light.success,
  },
  typeLabelOutward: {
    color: Colors.light.error,
  },
  typeBtnSubLabel: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    marginTop: 1,
  },
  textAreaContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
    minHeight: 72,
  },
  textAreaIcon: {
    marginTop: 3,
    marginRight: Spacing.sm,
  },
  textArea: {
    flex: 1,
    ...Typography.body,
    color: Colors.light.text,
    textAlignVertical: 'top',
    paddingTop: 0,
  },
  amountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surface,
    overflow: 'hidden',
  },
  amountPrefix: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    backgroundColor: Colors.light.surfaceMuted,
    borderRightWidth: 1,
    borderRightColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountInput: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    ...Typography.sectionTitle,
    color: Colors.light.text,
  },
  fieldError: {
    borderColor: Colors.light.error,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  cancelBtn: {
    flex: 1,
  },
  saveBtn: {
    flex: 2,
  },
});
