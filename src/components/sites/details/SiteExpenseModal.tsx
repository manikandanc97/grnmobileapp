import React from 'react';
import { View, Text, Modal, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput } from 'react-native';
import { IndianRupee, X } from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { Money } from '@/components/ui/Money';
import { Colors } from '@/constants/theme';
import { formatDateHuman } from '@/lib/dateUtils';
import { siteModalStyles as styles } from './siteModalStyles';

const EXPENSE_CATEGORIES = [
  { label: 'Fuel', value: 'Fuel' },
  { label: 'Transport', value: 'Transport' },
  { label: 'Food / Tea', value: 'Food / Refreshments' },
  { label: 'Tools', value: 'Tools' },
  { label: 'Equipment', value: 'Equipment Rental' },
  { label: 'Repair', value: 'Repair / Maintenance' },
  { label: 'Other', value: 'Miscellaneous' },
];

interface SiteExpenseModalProps {
  visible: boolean;
  isEditing: boolean;
  selectedDate: string;
  siteName: string;
  expTitle: string;
  expAmount: string;
  expCategory: string;
  expPaymentStatus: 'Paid' | 'Pending';
  expenseEntryTotal: number;
  projectedExpenseDailyTotal: number;
  isSaving: boolean;
  isSaveDisabled: boolean;
  onChangeTitle: (v: string) => void;
  onChangeAmount: (v: string) => void;
  onChangeCategory: (v: string) => void;
  onChangePaymentStatus: (v: 'Paid' | 'Pending') => void;
  onClose: () => void;
  onSave: () => void;
}

export function SiteExpenseModal({
  visible,
  isEditing,
  selectedDate,
  siteName,
  expTitle,
  expAmount,
  expCategory,
  expPaymentStatus,
  expenseEntryTotal,
  projectedExpenseDailyTotal,
  isSaving,
  isSaveDisabled,
  onChangeTitle,
  onChangeAmount,
  onChangeCategory,
  onChangePaymentStatus,
  onClose,
  onSave,
}: SiteExpenseModalProps) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.modalOverlay}
      >
        <View style={styles.modalCardWide}>
          <View style={styles.modalHeader}>
            <View style={styles.modalHeaderTitleWrap}>
              <View style={[styles.modalHeaderIconBox, { backgroundColor: Colors.light.errorBg }]}>
                <IndianRupee size={18} color={Colors.light.error} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {isEditing ? 'Edit Expense' : 'Add Expense'}
                </Text>
                <Text style={styles.modalSubtitle} numberOfLines={1}>
                  {formatDateHuman(selectedDate)} • {siteName}
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close expense modal"
              onPress={onClose}
              hitSlop={10}
              style={styles.modalCloseBtn}
            >
              <X size={18} color={Colors.light.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.modalScrollBody}
          >
            <View style={styles.modalField}>
              <Text style={styles.modalFieldLabel}>Expense Title / Particulars *</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. Generator Diesel, Tea, Safety Helmets"
                placeholderTextColor={Colors.light.textMuted}
                value={expTitle}
                onChangeText={onChangeTitle}
              />
            </View>

            <View style={styles.modalField}>
              <Text style={styles.modalFieldLabel}>Amount (₹) *</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. 1500"
                placeholderTextColor={Colors.light.textMuted}
                keyboardType="numeric"
                value={expAmount}
                onChangeText={onChangeAmount}
              />
            </View>

            <View style={styles.modalField}>
              <Text style={styles.modalFieldLabel}>Category</Text>
              <View style={styles.modalChipRow}>
                {EXPENSE_CATEGORIES.map((item) => (
                  <Pressable
                    key={item.value}
                    style={[styles.modalChip, expCategory === item.value && styles.modalChipActive]}
                    onPress={() => onChangeCategory(item.value)}
                  >
                    <Text style={[styles.modalChipText, expCategory === item.value && styles.modalChipTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.modalField}>
              <Text style={styles.modalFieldLabel}>Payment Status</Text>
              <View style={styles.modalChipRow}>
                {(['Paid', 'Pending'] as const).map((st) => (
                  <Pressable
                    key={st}
                    style={[
                      styles.modalChip,
                      expPaymentStatus === st && (st === 'Paid' ? styles.modalChipPaid : styles.modalChipPending),
                    ]}
                    onPress={() => onChangePaymentStatus(st)}
                  >
                    <Text
                      style={[
                        styles.modalChipText,
                        expPaymentStatus === st && (st === 'Paid' ? styles.modalChipPaidText : styles.modalChipPendingText),
                      ]}
                    >
                      {st}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.modalSummaryBox}>
              <View style={styles.modalSummaryRow}>
                <Text style={styles.modalSummaryLabel}>This expense total</Text>
                <Money amount={expenseEntryTotal} style={styles.modalSummaryValue} />
              </View>
              <View style={[styles.modalSummaryRow, styles.projectedTotalRow]}>
                <Text style={styles.projectedTotalLabel}>Daily total after save</Text>
                <Money amount={projectedExpenseDailyTotal} style={styles.projectedTotalValue} />
              </View>
            </View>
          </ScrollView>

          <View style={styles.modalBtnRow}>
            <Button
              title="Cancel"
              variant="secondary"
              onPress={onClose}
              style={{ flex: 1, marginRight: 8 }}
              disabled={isSaving}
            />
            <Button
              title={isSaving ? 'Saving...' : isEditing ? 'Update Expense' : 'Save Expense'}
              onPress={onSave}
              style={{ flex: 1 }}
              disabled={isSaveDisabled}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
