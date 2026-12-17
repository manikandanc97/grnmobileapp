import React, { useCallback, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/primitives/text';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { MaterialStockSummary, recordMaterialMovement } from '@/services/materials';
import { networkStatus } from '@/services/networkStatus';
import { generateUUID, offlineQueue } from '@/services/offlineQueue';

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
        `Only ${target.availableQuantity} ${target.unit} available.`
      );
      return;
    }
    if (movementType === 'ADJUSTMENT' && qty < 0 && target.availableQuantity + qty < 0) {
      toast.error(
        'Insufficient Stock',
        `Only ${target.availableQuantity} ${target.unit} available.`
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
        attemptId
      );
      await onSaved();
    } catch (err) {
      savingMovementRef.current = false;
      setSavingMovement(false);
      toast.error(
        'Update Failed',
        parseAppError(err, 'Could not record stock movement.').message,
        undefined,
        attemptId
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
    <BottomSheetModal
      visible
      title={`Update Stock — ${target.name}`}
      subtitle={`Available: ${target.availableQuantity} ${target.unit}`}
      onClose={handleClose}
      closeAccessibilityLabel="Close stock movement modal"
      dismissOnBackdropPress={!savingMovement}
      testID="stock-movement-modal"
    >
      <View className="gap-sm pt-xs pb-sm">
        <View className="flex-row gap-sm">
          {(['USAGE', 'RETURN', 'ADJUSTMENT'] as const).map((t) => {
            const active = movementType === t;
            return (
              <Pressable
                key={t}
                testID={`movement-type-${t}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  setMovementType(t);
                  if (t !== 'ADJUSTMENT' && movementQty.trim().startsWith('-')) {
                    setMovementQty(movementQty.trim().slice(1));
                  }
                }}
                className={cn(
                  'flex-1 py-smd rounded-md border items-center justify-center active:opacity-pressed',
                  active
                    ? 'bg-brand-bg border-brand'
                    : 'bg-surface border-border-strong'
                )}
              >
                <Text
                  variant="muted"
                  className={cn(
                    'font-semibold',
                    active ? 'text-brand font-bold' : 'text-foreground-secondary'
                  )}
                >
                  {t}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {movementType === 'ADJUSTMENT' ? (
          <View className="flex-row gap-sm">
            <Pressable
              testID="adjustment-dir-add"
              accessibilityRole="button"
              accessibilityState={{ selected: movementDirection === 'add' }}
              onPress={() => setMovementDirection('add')}
              className={cn(
                'flex-1 py-smd rounded-md border items-center justify-center active:opacity-pressed',
                movementDirection === 'add'
                  ? 'bg-brand-bg border-brand'
                  : 'bg-surface border-border-strong'
              )}
            >
              <Text
                variant="muted"
                className={cn(
                  'font-semibold',
                  movementDirection === 'add'
                    ? 'text-brand font-bold'
                    : 'text-foreground-secondary'
                )}
              >
                + Increase
              </Text>
            </Pressable>
            <Pressable
              testID="adjustment-dir-sub"
              accessibilityRole="button"
              accessibilityState={{ selected: movementDirection === 'sub' }}
              onPress={() => setMovementDirection('sub')}
              className={cn(
                'flex-1 py-smd rounded-md border items-center justify-center active:opacity-pressed',
                movementDirection === 'sub'
                  ? 'bg-brand-bg border-brand'
                  : 'bg-surface border-border-strong'
              )}
            >
              <Text
                variant="muted"
                className={cn(
                  'font-semibold',
                  movementDirection === 'sub'
                    ? 'text-brand font-bold'
                    : 'text-foreground-secondary'
                )}
              >
                - Decrease
              </Text>
            </Pressable>
          </View>
        ) : null}

        <FormField className="mb-0">
          <TextField
            testID="movement-qty-input"
            accessibilityLabel="Stock movement quantity"
            keyboardType="decimal-pad"
            placeholder={
              movementType === 'ADJUSTMENT'
                ? `Quantity in ${target.unit}`
                : `Quantity (${target.unit})`
            }
            value={movementQty}
            onChangeText={setMovementQty}
            editable={!savingMovement}
          />
        </FormField>

        <FormField className="mb-0">
          <TextField
            testID="movement-remarks-input"
            accessibilityLabel="Stock movement remarks"
            placeholder="Remarks / used for (optional)"
            value={movementRemarks}
            onChangeText={setMovementRemarks}
            editable={!savingMovement}
          />
        </FormField>

        <View className="flex-row gap-sm pt-sm">
          <Button
            title="Cancel"
            variant="outline"
            onPress={handleClose}
            className="flex-1"
            disabled={savingMovement}
          />
          <Button
            title="Save"
            loading={savingMovement}
            loadingText="Saving..."
            onPress={() => void handleSave()}
            className="flex-1"
            disabled={savingMovement}
          />
        </View>
      </View>
    </BottomSheetModal>
  );
}
