import React from 'react';
import { View, Text, Modal, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput } from 'react-native';
import { Package, X } from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { Money } from '@/components/ui/Money';
import { Colors } from '@/constants/theme';
import { formatDateHuman } from '@/lib/dateUtils';
import { siteModalStyles as styles } from './siteModalStyles';

const MATERIAL_CATEGORIES = ['Cement', 'Sand', 'Steel', 'Aggregate', 'Bricks', 'Tiles', 'Electrical', 'Plumbing', 'Paint', 'Other'];
const MATERIAL_UNITS = ['Bags', 'Loads', 'Tons', 'Kg', 'Nos', 'Sq.ft', 'Cft'];

interface SiteMaterialModalProps {
  visible: boolean;
  isEditing: boolean;
  selectedDate: string;
  siteName: string;
  matName: string;
  matCategory: string;
  matQuantity: string;
  matUnit: string;
  matUnitPrice: string;
  materialEntryTotal: number;
  projectedMaterialDailyTotal: number;
  isSaving: boolean;
  isSaveDisabled: boolean;
  onChangeName: (v: string) => void;
  onChangeCategory: (v: string) => void;
  onChangeQuantity: (v: string) => void;
  onChangeUnit: (v: string) => void;
  onChangeUnitPrice: (v: string) => void;
  onClose: () => void;
  onSave: () => void;
}

export function SiteMaterialModal({
  visible,
  isEditing,
  selectedDate,
  siteName,
  matName,
  matCategory,
  matQuantity,
  matUnit,
  matUnitPrice,
  materialEntryTotal,
  projectedMaterialDailyTotal,
  isSaving,
  isSaveDisabled,
  onChangeName,
  onChangeCategory,
  onChangeQuantity,
  onChangeUnit,
  onChangeUnitPrice,
  onClose,
  onSave,
}: SiteMaterialModalProps) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.modalOverlay}
      >
        <View style={styles.modalCardWide}>
          <View style={styles.modalHeader}>
            <View style={styles.modalHeaderTitleWrap}>
              <View style={[styles.modalHeaderIconBox, { backgroundColor: Colors.light.brandBg }]}>
                <Package size={18} color={Colors.light.brand} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {isEditing ? 'Edit Material' : 'Add Material'}
                </Text>
                <Text style={styles.modalSubtitle} numberOfLines={1}>
                  {formatDateHuman(selectedDate)} • {siteName}
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close material modal"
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
              <Text style={styles.modalFieldLabel}>Material Name *</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. Ultratech Cement, 12mm Steel, Sand"
                placeholderTextColor={Colors.light.textMuted}
                value={matName}
                onChangeText={onChangeName}
              />
            </View>

            <View style={styles.modalField}>
              <Text style={styles.modalFieldLabel}>Category</Text>
              <View style={styles.modalChipRow}>
                {MATERIAL_CATEGORIES.map((cat) => (
                  <Pressable
                    key={cat}
                    style={[styles.modalChip, matCategory === cat && styles.modalChipActive]}
                    onPress={() => onChangeCategory(cat)}
                  >
                    <Text style={[styles.modalChipText, matCategory === cat && styles.modalChipTextActive]}>
                      {cat}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.modalRowFields}>
              <View style={[styles.modalField, { flex: 1, marginRight: 8 }]}>
                <Text style={styles.modalFieldLabel}>Quantity *</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="e.g. 50"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="numeric"
                  value={matQuantity}
                  onChangeText={onChangeQuantity}
                />
              </View>
              <View style={[styles.modalField, { flex: 1 }]}>
                <Text style={styles.modalFieldLabel}>Unit Rate (₹ / unit)</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="e.g. 380"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="numeric"
                  value={matUnitPrice}
                  onChangeText={onChangeUnitPrice}
                />
              </View>
            </View>

            <View style={styles.modalField}>
              <Text style={styles.modalFieldLabel}>Unit</Text>
              <View style={styles.modalChipRow}>
                {MATERIAL_UNITS.map((u) => (
                  <Pressable
                    key={u}
                    style={[styles.modalChip, matUnit === u && styles.modalChipActive]}
                    onPress={() => onChangeUnit(u)}
                  >
                    <Text style={[styles.modalChipText, matUnit === u && styles.modalChipTextActive]}>
                      {u}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.modalSummaryBox}>
              <View style={styles.modalSummaryRow}>
                <Text style={styles.modalSummaryLabel}>This material total</Text>
                <Money amount={materialEntryTotal} style={styles.modalSummaryValue} />
              </View>
              <View style={[styles.modalSummaryRow, styles.projectedTotalRow]}>
                <Text style={styles.projectedTotalLabel}>Daily total after save</Text>
                <Money amount={projectedMaterialDailyTotal} style={styles.projectedTotalValue} />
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
              title={isSaving ? 'Saving...' : isEditing ? 'Update Material' : 'Save Material'}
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
