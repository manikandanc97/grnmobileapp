import React, { ComponentRef, RefObject } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import type { MaterialUnitRateSuggestion, RankedSuggestion } from '@/lib/expenseSuggestions';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { IconSizes } from '@/constants/theme';
import {
  formatCurrency,
  type QuickExpenseEntryKind,
} from '@/lib/quickExpenseForm';
import type { ExpenseEntryMode } from '@/types/database';
import { AutocompleteField } from '@/components/ui/AutocompleteField';
import { DateField } from '@/components/ui/DateField';
import { FormField } from '@/components/ui/FormField';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { SelectField, type SelectOption } from '@/components/ui/SelectField';
import { TextField } from '@/components/ui/TextField';
import { HelpInfoButton } from '@/components/help/HelpInfoButton';
import type { HelpCalculationData } from '@/types/help';
import { QuickExpenseQuantityRateFields } from './QuickExpenseQuantityRateFields';

interface SiteQuickExpenseFieldsProps {
  isLabourAdvance: boolean;
  isOffline: boolean;
  saving: boolean;
  entryKind: QuickExpenseEntryKind;
  onEntryKindChange: (kind: QuickExpenseEntryKind) => void;
  workGroup: string;
  onWorkGroupChange: (value: string) => void;
  workGroupOptions: SelectOption[];
  expenseDate: Date;
  onDateChange: (date: Date) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  descriptionSuggestions: RankedSuggestion[];
  unitRateSuggestion?: MaterialUnitRateSuggestion | null;
  onApplyUnitRateSuggestion?: () => void;
  entryMode: ExpenseEntryMode;
  onModeChange: (mode: ExpenseEntryMode) => void;
  directAmount: string;
  onDirectAmountChange: (value: string) => void;
  quantity: string;
  onQuantityChange: (value: string) => void;
  unit: string;
  onUnitChange: (value: string) => void;
  rate: string;
  onRateChange: (value: string) => void;
  computedAmount: number | null;
  formulaPreview: string | null;
  supplierName: string;
  onSupplierNameChange: (value: string) => void;
  supplierSuggestions: RankedSuggestion[];
  notes: string;
  onNotesChange: (value: string) => void;
  errors: Record<string, string>;
  clearFieldError: (field: string) => void;
  suggestionsLoading: boolean;
  searchingField: string | null;
  scheduleRemoteSearch: (field: 'description' | 'supplier', query: string) => void;
  cancelPendingSearch: () => void;
  amountInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  quantityInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  unitInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  rateInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  supplierInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
}

export function SiteQuickExpenseFields({
  isLabourAdvance,
  isOffline,
  saving,
  entryKind,
  onEntryKindChange,
  workGroup,
  onWorkGroupChange,
  workGroupOptions,
  expenseDate,
  onDateChange,
  description,
  onDescriptionChange,
  descriptionSuggestions,
  unitRateSuggestion,
  onApplyUnitRateSuggestion,
  entryMode,
  onModeChange,
  directAmount,
  onDirectAmountChange,
  quantity,
  onQuantityChange,
  unit,
  onUnitChange,
  rate,
  onRateChange,
  computedAmount,
  formulaPreview,
  supplierName,
  onSupplierNameChange,
  supplierSuggestions,
  notes,
  onNotesChange,
  errors,
  clearFieldError,
  suggestionsLoading,
  searchingField,
  scheduleRemoteSearch,
  cancelPendingSearch,
  amountInputRef,
  quantityInputRef,
  unitInputRef,
  rateInputRef,
  supplierInputRef,
}: SiteQuickExpenseFieldsProps) {
  return (
    <>
      <View className="gap-xs">
        <View className="flex-row items-center justify-between">
          <Text variant="default" className="text-form-label text-heading">
            Entry Type
          </Text>
          <HelpInfoButton
            helpId="expense.add_entry"
            calculation={
              !isLabourAdvance && entryMode === 'quantity_rate'
                ? ({
                    heading: 'Automatic Amount Calculation',
                    formula: 'Calculated Total = Quantity × Rate',
                    rows: [
                      {
                        label: 'Quantity',
                        value: `${quantity.trim() || '0'}${unit.trim() ? ` ${unit.trim()}` : ''}`,
                      },
                      {
                        label: 'Rate',
                        value: formatCurrency(parseFloat(rate) || 0),
                        operator: '×',
                      },
                      {
                        label: 'Calculated Total',
                        value: formatCurrency(computedAmount ?? 0),
                        operator: '=',
                        isResult: true,
                      },
                    ],
                  } satisfies HelpCalculationData)
                : null
            }
            accessibilityLabel="Help for Expense Entry Type and Modes"
          />
        </View>
        <SegmentedControl<QuickExpenseEntryKind>
          variant="subtle"
          disabled={saving}
          value={entryKind}
          onChange={onEntryKindChange}
          options={[
            {
              key: 'expense',
              label: 'Expense',
              icon: (active) => (
                <AppIcon name="expense" size={IconSizes.sm} tone={active ? 'brand' : 'secondary'} />
              ),
            },
            {
              key: 'labour_advance',
              label: 'Labour Advance',
              icon: (active) => (
                <AppIcon name="advance" size={IconSizes.sm} tone={active ? 'brand' : 'secondary'} />
              ),
            },
          ]}
        />
      </View>

      {isLabourAdvance ? (
        <View className="gap-xs">
          <FormField id="workGroup" label="Work Group (for Weekly Deduction)" className="mb-0">
            <SelectField
              value={workGroup}
              options={workGroupOptions}
              onChange={onWorkGroupChange}
              placeholder="Select work group"
              leftIcon={<AppIcon name="hardHat" size={IconSizes.md} tone="secondary" />}
              disabled={saving}
            />
          </FormField>
          <View
            className="flex-row items-start gap-xs rounded-input bg-surface-muted border border-border-subtle px-smd py-xs"
            testID="labour-advance-guidance"
          >
            <View className="mt-0.5 shrink-0">
              <AppIcon name="info" size={IconSizes.sm} tone="brand" />
            </View>
            <Text variant="muted" className="flex-1 text-foreground-secondary">
              {workGroup === 'general'
                ? 'General (Site-Wide) advances deduct automatically from any remaining unpaid weekly wages across work groups after group-specific advances.'
                : 'Deducts first from this work group’s weekly wages during weekly salary settlement.'}
            </Text>
          </View>
        </View>
      ) : null}

      <FormField id="date" label="Date" required error={errors.date} className="mb-0">
        <DateField
          value={expenseDate}
          onChange={(d) => {
            onDateChange(d);
            clearFieldError('date');
          }}
          error={errors.date}
          disabled={saving}
        />
      </FormField>

      <FormField id="description" label="Description" required error={errors.description} className="mb-0">
        <AutocompleteField
          id="description"
          placeholder={
            isLabourAdvance
              ? 'e.g. Mason Advance, Painter Advance'
              : 'e.g. Cement, Sand, Electrical, JCB, Centring'
          }
          value={description}
          suggestions={descriptionSuggestions}
          loadingSuggestions={suggestionsLoading || searchingField === 'description'}
          isOffline={isOffline}
          onChangeText={(v) => {
            onDescriptionChange(v);
            clearFieldError('description');
            scheduleRemoteSearch('description', v);
          }}
          onSelectSuggestion={(selected) => {
            onDescriptionChange(selected);
            clearFieldError('description');
          }}
          onDismissSuggestions={cancelPendingSearch}
          returnKeyType="next"
          nextFieldRef={isLabourAdvance || entryMode === 'lump_sum' ? amountInputRef : quantityInputRef}
          error={errors.description}
          editable={!saving}
        />
      </FormField>

      {!isLabourAdvance ? (
        <FormField label="Entry Mode" className="mb-0">
          <SegmentedControl<ExpenseEntryMode>
            variant="subtle"
            disabled={saving}
            value={entryMode}
            onChange={onModeChange}
            options={[
              {
                key: 'lump_sum',
                label: 'Direct Amount',
                icon: (active) => (
                  <AppIcon name="currency" size={IconSizes.sm} tone={active ? 'brand' : 'secondary'} />
                ),
              },
              {
                key: 'quantity_rate',
                label: 'Quantity × Rate',
                icon: (active) => (
                  <AppIcon name="quantity" size={IconSizes.sm} tone={active ? 'brand' : 'secondary'} />
                ),
              },
            ]}
          />
        </FormField>
      ) : null}

      {!isLabourAdvance && entryMode === 'quantity_rate' && unitRateSuggestion && onApplyUnitRateSuggestion ? (
        <View
          className="rounded-input bg-surface-muted border border-border px-smd py-sm gap-xs"
          testID="material-unit-rate-suggestion"
        >
          <View className="flex-row items-center justify-between gap-sm">
            <View className="flex-1 min-w-0">
              <Text variant="muted" className="text-caption font-semibold text-foreground">
                {[
                  unitRateSuggestion.unit ? `Unit: ${unitRateSuggestion.unit}` : null,
                  unitRateSuggestion.rate !== undefined
                    ? `Rate: ${formatCurrency(unitRateSuggestion.rate)}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              <Text variant="muted" className="text-caption text-muted mt-0.5">
                {unitRateSuggestion.isCurrentSite
                  ? 'Previous entry for this site (not current market price)'
                  : 'Previous entry from your sites (not current market price)'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Use previous unit and rate values"
              testID="use-suggested-values-btn"
              disabled={saving}
              onPress={onApplyUnitRateSuggestion}
              className="min-h-touch-min px-smd rounded-sm bg-brand-bg border border-brand items-center justify-center shrink-0 active:opacity-pressed"
            >
              <Text className="text-caption font-bold text-brand">Use Values</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {isLabourAdvance || entryMode === 'lump_sum' ? (
        <FormField id="directAmount" label="Amount (₹)" required error={errors.directAmount} className="mb-0">
          <TextField
            ref={amountInputRef}
            id="directAmount"
            placeholder="0.00"
            keyboardType="decimal-pad"
            value={directAmount}
            onChangeText={(v) => {
              onDirectAmountChange(v);
              clearFieldError('directAmount');
            }}
            leftIcon={
              <AppIcon
                name="currency"
                size={IconSizes.md}
                tone={errors.directAmount ? 'error' : 'brand'}
              />
            }
            containerClassName={errors.directAmount ? undefined : 'bg-brand-bg'}
            className={directAmount.length > 0 ? 'font-semibold text-heading' : undefined}
            error={errors.directAmount}
            editable={!saving}
            returnKeyType="next"
            nextFieldRef={supplierInputRef}
          />
        </FormField>
      ) : (
        <QuickExpenseQuantityRateFields
          quantity={quantity}
          unit={unit}
          rate={rate}
          errors={errors}
          saving={saving}
          quantityInputRef={quantityInputRef}
          unitInputRef={unitInputRef}
          rateInputRef={rateInputRef}
          supplierInputRef={supplierInputRef}
          onChangeQuantity={(v) => {
            onQuantityChange(v);
            clearFieldError('quantity');
          }}
          onChangeUnit={(v) => {
            onUnitChange(v);
            clearFieldError('unit');
          }}
          onChangeRate={(v) => {
            onRateChange(v);
            clearFieldError('rate');
          }}
        />
      )}

      {!isLabourAdvance && entryMode === 'quantity_rate' ? (
        <View className="bg-brand-bg border border-border-subtle rounded-input px-md py-smd">
          <View className="flex-row items-center justify-between gap-sm">
            <Text variant="default" className="text-form-label text-foreground-secondary">
              Calculated Total
            </Text>
            <Text variant="default" className="text-financial-large text-brand">
              {formatCurrency(computedAmount ?? 0)}
            </Text>
          </View>
          {formulaPreview ? (
            <Text variant="muted" className="text-foreground mt-xs">
              {formulaPreview}
            </Text>
          ) : (
            <Text variant="muted" className="text-muted mt-xs">
              Enter quantity and rate to calculate total
            </Text>
          )}
        </View>
      ) : null}

      <FormField
        id="supplierName"
        label={isLabourAdvance ? 'Worker / Recipient (Optional)' : 'Supplier / Shop (Optional)'}
        className="mb-0"
      >
        <AutocompleteField
          ref={supplierInputRef}
          id="supplierName"
          placeholder={isLabourAdvance ? 'e.g. Murugan, Painting Team' : 'e.g. Sri Lakshmi Traders'}
          value={supplierName}
          suggestions={supplierSuggestions}
          loadingSuggestions={suggestionsLoading || searchingField === 'supplier'}
          isOffline={isOffline}
          onChangeText={(v) => {
            onSupplierNameChange(v);
            scheduleRemoteSearch('supplier', v);
          }}
          onSelectSuggestion={onSupplierNameChange}
          onDismissSuggestions={cancelPendingSearch}
          leftIcon={<AppIcon name="supplier" size={IconSizes.sm} tone="muted" />}
          editable={!saving}
        />
      </FormField>

      <OptionalDetails initiallyOpen={Boolean(notes.trim())} title="Notes (optional)">
        <FormField id="notes" label="Notes" className="mb-0">
          <TextField
            id="notes"
            placeholder="Add any extra details or bill info..."
            multiline
            numberOfLines={3}
            value={notes}
            onChangeText={onNotesChange}
            editable={!saving}
          />
        </FormField>
      </OptionalDetails>
    </>
  );
}
