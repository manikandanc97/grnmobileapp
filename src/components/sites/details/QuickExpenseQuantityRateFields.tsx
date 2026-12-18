import React, { type ComponentRef } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';

const UNIT_PRESETS = ['Sq Ft', 'Bags', 'Nos', 'Cft', 'Trips'] as const;

interface QuickExpenseQuantityRateFieldsProps {
  quantity: string;
  unit: string;
  rate: string;
  errors: Record<string, string>;
  saving: boolean;
  quantityInputRef: React.RefObject<ComponentRef<typeof TextInput> | null>;
  unitInputRef: React.RefObject<ComponentRef<typeof TextInput> | null>;
  rateInputRef: React.RefObject<ComponentRef<typeof TextInput> | null>;
  supplierInputRef: React.RefObject<ComponentRef<typeof TextInput> | null>;
  onChangeQuantity: (val: string) => void;
  onChangeUnit: (val: string) => void;
  onChangeRate: (val: string) => void;
}

export function QuickExpenseQuantityRateFields({
  quantity,
  unit,
  rate,
  errors,
  saving,
  quantityInputRef,
  unitInputRef,
  rateInputRef,
  supplierInputRef,
  onChangeQuantity,
  onChangeUnit,
  onChangeRate,
}: QuickExpenseQuantityRateFieldsProps) {
  return (
    <View className="gap-md">
      <View className="flex-row gap-sm">
        <FormField
          id="quantity"
          label="Quantity"
          required
          error={errors.quantity}
          className="flex-1 mb-0"
        >
          <TextField
            ref={quantityInputRef}
            id="quantity"
            placeholder="e.g. 80"
            keyboardType="decimal-pad"
            value={quantity}
            onChangeText={onChangeQuantity}
            leftIcon={<AppIcon name="quantity" size={IconSizes.sm} tone="muted" />}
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
          className="flex-1 mb-0"
        >
          <TextField
            ref={unitInputRef}
            id="unit"
            placeholder="Sq Ft, Bags, Nos"
            maxLength={30}
            value={unit}
            onChangeText={onChangeUnit}
            leftIcon={<AppIcon name="unit" size={IconSizes.sm} tone="muted" />}
            error={errors.unit}
            editable={!saving}
            returnKeyType="next"
            nextFieldRef={rateInputRef}
          />
        </FormField>
      </View>

      <View className="flex-row flex-wrap gap-xs mt-xs">
        {UNIT_PRESETS.map((preset) => {
          const active = unit.trim().toLowerCase() === preset.toLowerCase();
          return (
            <Pressable
              key={preset}
              accessibilityRole="button"
              accessibilityLabel={`Use unit ${preset}`}
              disabled={saving}
              onPress={() => onChangeUnit(preset)}
              className={cn(
                'px-smd py-1 rounded-full border',
                active ? 'bg-brand-bg border-brand' : 'bg-surface-muted border-border',
              )}
            >
              <Text
                variant="muted"
                className={cn(
                  'font-semibold',
                  active ? 'text-brand' : 'text-foreground-secondary',
                )}
              >
                {preset}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <FormField
        id="rate"
        label="Rate (₹)"
        required
        error={errors.rate}
        className="mb-0"
      >
        <TextField
          ref={rateInputRef}
          id="rate"
          placeholder="e.g. 320 or 10.70"
          keyboardType="decimal-pad"
          value={rate}
          onChangeText={onChangeRate}
          leftIcon={<AppIcon name="currency" size={IconSizes.sm} tone="muted" />}
          error={errors.rate}
          editable={!saving}
          returnKeyType="next"
          nextFieldRef={supplierInputRef}
        />
      </FormField>
    </View>
  );
}
