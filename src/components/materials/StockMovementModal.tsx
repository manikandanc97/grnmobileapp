import React, { useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  Modal,
  Pressable,
  TextInput,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { X } from 'lucide-react-native';
import { MaterialStockSummary, recordMaterialMovement } from '@/services/materials';
import { networkStatus } from '@/services/networkStatus';
import { offlineQueue, generateUUID } from '@/services/offlineQueue';
import { Button } from '@/components/ui/Button';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import {
  Colors,
  InputTokens,
  ModalTokens,
  Radius,
  Shadows,
  Spacing,
  TouchTargets,
  Typography,
} from '@/constants/theme';

export interface StockMovementModalProps {
  target: MaterialStockSummary | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}

/**
 * Shared Stock Movement modal (USAGE, RETURN, ADJUSTMENT) used by both
 * standalone Materials and Site Details Materials tab.
 */
export function StockMovementModal({ target, onClose, onSaved }: StockMovementModalProps) {
  const [movementType, setMovementType] = useState<'USAGE' | 'RETURN' | 'ADJUSTMENT'>('USAGE');
  const [movementDirection, setMovementDirection] = useState<'add' | 'sub'>('add');
  const [movementQty, setMovementQty] = useState('');
  const [movementRemarks, setMovementRemarks] = useState('');
  const [savingMovement, setSavingMovement] = useState(false);
  const savingMovementRef = useRef(false);

  const resetForm = useCallback(() => {
    setMovementType('USAGE');
    setMovementDirection('add');
    setMovementQty('');
    setMovementRemarks('');
  }, []);

  const handleClose = useCallback(() => {
    if (savingMovementRef.current) return;
    resetForm();
    onClose();
  }, [onClose, resetForm]);

  const handleSave = useCallback(async () => {
    if (!target || savingMovementRef.current || savingMovement) return;
    const trimmedQty = movementQty.trim();
    const isSignedPattern =
      movementType === 'ADJUSTMENT' ? /^[+-]?\d+(\.\d+)?$/ : /^\d+(\.\d+)?$/;
    const rawNum = Number(trimmedQty);
    if (!trimmedQty || !isSignedPattern.test(trimmedQty) || !Number.isFinite(rawNum)) {
      toast.error('Invalid Quantity', 'Enter a valid quantity.');
      return;
    }

    const hasExplicitSign = trimmedQty.startsWith('-') || trimmedQty.startsWith('+');
    const qty =
      movementType === 'ADJUSTMENT' && !hasExplicitSign && movementDirection === 'sub'
        ? -rawNum
        : rawNum;

    if (movementType === 'ADJUSTMENT' && qty === 0) {
      toast.error('Invalid Quantity', 'Adjustment quantity cannot be zero.');
      return;
    }
    if (movementType !== 'ADJUSTMENT' && qty <= 0) {
      toast.error('Invalid Quantity', 'Enter a positive quantity.');
      return;
    }
    if (movementType === 'USAGE' && qty > target.availableQuantity) {
      toast.error(
        'Insufficient Stock',
        `Only ${target.availableQuantity} ${target.unit} available.`,
      );
      return;
    }
    if (movementType === 'ADJUSTMENT' && qty < 0 && target.availableQuantity + qty < 0) {
      toast.error(
        'Insufficient Stock',
        `Only ${target.availableQuantity} ${target.unit} available.`,
      );
      return;
    }

    const movementId = generateUUID();
    const attemptId = `material-movement:${Date.now()}`;
    savingMovementRef.current = true;
    setSavingMovement(true);
    try {
      await recordMaterialMovement({
        site_id: target.siteId,
        material_name: target.name,
        unit: target.unit,
        movement_type: movementType,
        quantity: qty,
        remarks: movementRemarks,
        idempotency_key: movementId,
      });
      const isOfflineSave =
        offlineQueue.consumeEnqueuedOffline(movementId) ||
        !networkStatus.getNetworkState().isConnected;
      savingMovementRef.current = false;
      setSavingMovement(false);
      resetForm();
      onClose();
      toast.success(
        isOfflineSave ? 'Saved locally' : 'Stock Updated',
        isOfflineSave
          ? 'Stock movement will sync when online.'
          : `${movementType}: ${qty} ${target.unit} of ${target.name}`,
        undefined,
        attemptId,
      );
      await onSaved();
    } catch (err) {
      savingMovementRef.current = false;
      setSavingMovement(false);
      toast.error(
        'Update Failed',
        parseAppError(err, 'Could not record stock movement.').message,
        undefined,
        attemptId,
      );
    }
  }, [
    target,
    savingMovement,
    movementQty,
    movementType,
    movementDirection,
    movementRemarks,
    resetForm,
    onClose,
    onSaved,
  ]);

  if (!target) return null;

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.modalBackdrop}
        testID="stock-movement-modal"
      >
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle} numberOfLines={2}>
              Update Stock — {target.name}
            </Text>
            <Pressable
              testID="movement-modal-close"
              accessibilityRole="button"
              accessibilityLabel="Close stock movement modal"
              onPress={handleClose}
              disabled={savingMovement}
              style={styles.modalCloseBtn}
            >
              <X size={20} color={Colors.light.textSecondary} strokeWidth={2} />
            </Pressable>
          </View>
          <Text style={styles.modalSub}>
            Available: {target.availableQuantity} {target.unit}
          </Text>

          <View style={styles.typeRow}>
            {(['USAGE', 'RETURN', 'ADJUSTMENT'] as const).map((t) => (
              <Pressable
                key={t}
                testID={`movement-type-${t}`}
                accessibilityRole="button"
                accessibilityState={{ selected: movementType === t }}
                onPress={() => {
                  setMovementType(t);
                  if (t !== 'ADJUSTMENT' && movementQty.trim().startsWith('-')) {
                    setMovementQty(movementQty.trim().slice(1));
                  }
                }}
                style={[styles.typeChip, movementType === t && styles.typeChipActive]}
              >
                <Text style={[styles.typeChipText, movementType === t && styles.typeChipTextActive]}>
                  {t}
                </Text>
              </Pressable>
            ))}
          </View>

          {movementType === 'ADJUSTMENT' && (
            <View style={styles.typeRow}>
              <Pressable
                testID="adjustment-dir-add"
                accessibilityRole="button"
                accessibilityState={{ selected: movementDirection === 'add' }}
                onPress={() => setMovementDirection('add')}
                style={[styles.typeChip, movementDirection === 'add' && styles.typeChipActive]}
              >
                <Text
                  style={[
                    styles.typeChipText,
                    movementDirection === 'add' && styles.typeChipTextActive,
                  ]}
                >
                  + Increase
                </Text>
              </Pressable>
              <Pressable
                testID="adjustment-dir-sub"
                accessibilityRole="button"
                accessibilityState={{ selected: movementDirection === 'sub' }}
                onPress={() => setMovementDirection('sub')}
                style={[styles.typeChip, movementDirection === 'sub' && styles.typeChipActive]}
              >
                <Text
                  style={[
                    styles.typeChipText,
                    movementDirection === 'sub' && styles.typeChipTextActive,
                  ]}
                >
                  - Decrease
                </Text>
              </Pressable>
            </View>
          )}

          <TextInput
            testID="movement-qty-input"
            accessibilityLabel="Stock movement quantity"
            style={styles.modalInput}
            keyboardType="decimal-pad"
            placeholderTextColor={Colors.light.textMuted}
            placeholder={
              movementType === 'ADJUSTMENT'
                ? `Quantity in ${target.unit}`
                : `Quantity (${target.unit})`
            }
            value={movementQty}
            onChangeText={setMovementQty}
          />
          <TextInput
            testID="movement-remarks-input"
            accessibilityLabel="Stock movement remarks"
            style={[styles.modalInput, styles.modalRemarksInput]}
            placeholderTextColor={Colors.light.textMuted}
            placeholder="Remarks / used for (optional)"
            value={movementRemarks}
            onChangeText={setMovementRemarks}
          />

          <View style={styles.modalActions}>
            <Button
              title="Cancel"
              variant="outline"
              onPress={handleClose}
              style={{ flex: 1 }}
              disabled={savingMovement}
            />
            <Button
              title={savingMovement ? 'Saving...' : 'Save'}
              onPress={() => void handleSave()}
              style={{ flex: 1 }}
              disabled={savingMovement}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: ModalTokens.dialogRadius,
    padding: ModalTokens.padding,
    gap: Spacing.smd,
    ...Shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  modalTitle: {
    ...Typography.sectionTitle,
    color: Colors.light.text,
    flex: 1,
  },
  modalCloseBtn: {
    minWidth: TouchTargets.min,
    minHeight: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -Spacing.sm,
  },
  modalSub: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
  },
  typeRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  typeChip: {
    flex: 1,
    minHeight: TouchTargets.compactVisual,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeChipActive: {
    backgroundColor: Colors.light.selectedBg,
    borderColor: Colors.light.brand,
  },
  typeChipText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  typeChipTextActive: {
    color: Colors.light.brand,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: InputTokens.borderRadius,
    paddingHorizontal: InputTokens.paddingHorizontal,
    minHeight: InputTokens.minHeight,
    ...Typography.body,
    color: Colors.light.text,
    backgroundColor: Colors.light.background,
  },
  modalRemarksInput: {
    minHeight: InputTokens.minHeight,
  },
  modalActions: {
    flexDirection: 'row',
    gap: Spacing.smd,
    marginTop: Spacing.xs,
  },
});
