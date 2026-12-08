import React from 'react';
import { View, Text, Modal, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput } from 'react-native';
import { X } from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { Colors } from '@/constants/theme';
import { WORKER_ROLES } from '@/services/siteLabor';
import { siteModalStyles as styles } from './siteModalStyles';

interface SiteRatesModalProps {
  visible: boolean;
  siteName: string;
  workerRates: Record<string, string>;
  isSaving: boolean;
  isSaveDisabled?: boolean;
  onChangeRate: (roleKey: string, value: string) => void;
  onClose: () => void;
  onSave: () => void;
}

export function SiteRatesModal({
  visible,
  siteName,
  workerRates,
  isSaving,
  isSaveDisabled = false,
  onChangeRate,
  onClose,
  onSave,
}: SiteRatesModalProps) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.modalOverlay}
      >
        <View style={styles.modalCardWide}>
          <View style={styles.modalHeader}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.modalTitle} numberOfLines={1}>Update Site Daily Wage Rates</Text>
              <Text style={styles.modalSubtitle} numberOfLines={2}>
                Set default daily wage rates for workers on {siteName}.
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close wage rates modal"
              onPress={onClose}
              hitSlop={10}
              style={styles.modalCloseBtn}
            >
              <X size={20} color={Colors.light.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.modalScrollBody}
          >
            {WORKER_ROLES.map((role) => (
              <View key={role.key} style={styles.modalField}>
                <Text style={styles.modalFieldLabel}>{role.label} Rate per shift (₹)</Text>
                <TextInput
                  style={styles.modalInput}
                  keyboardType="number-pad"
                  value={workerRates[role.key] || ''}
                  onChangeText={(val) => onChangeRate(role.key, val.replace(/[^0-9.]/g, ''))}
                  placeholder={`e.g. ${role.defaultRate}`}
                />
              </View>
            ))}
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
              title={isSaving ? 'Saving...' : 'Save Rates'}
              onPress={onSave}
              style={{ flex: 1 }}
              disabled={isSaving || isSaveDisabled}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
