import React, { ComponentRef, RefObject } from 'react';
import { TextInput, View } from 'react-native';
import type { RankedSuggestion } from '@/lib/expenseSuggestions';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { AutocompleteField } from '@/components/ui/AutocompleteField';
import { DateField } from '@/components/ui/DateField';
import { FormField } from '@/components/ui/FormField';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { TextField } from '@/components/ui/TextField';

interface SiteReceiptFormFieldsProps {
  isEdit: boolean;
  isOffline: boolean;
  saving: boolean;
  hasOptionalValues: boolean;
  amount: string;
  onAmountChange: (value: string) => void;
  receiptDate: Date;
  onDateChange: (date: Date) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  descriptionSuggestions: RankedSuggestion[];
  receivedFrom: string;
  onReceivedFromChange: (value: string) => void;
  receivedFromSuggestions: RankedSuggestion[];
  notes: string;
  onNotesChange: (value: string) => void;
  errors: Record<string, string>;
  clearFieldError: (field: string) => void;
  suggestionsLoading: boolean;
  searchingField: string | null;
  scheduleRemoteSearch: (field: 'description' | 'supplier', query: string) => void;
  cancelPendingSearch: () => void;
  amountInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  descriptionInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  receivedFromInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  notesInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
}

export function SiteReceiptFormFields({
  isEdit,
  isOffline,
  saving,
  hasOptionalValues,
  amount,
  onAmountChange,
  receiptDate,
  onDateChange,
  description,
  onDescriptionChange,
  descriptionSuggestions,
  receivedFrom,
  onReceivedFromChange,
  receivedFromSuggestions,
  notes,
  onNotesChange,
  errors,
  clearFieldError,
  suggestionsLoading,
  searchingField,
  scheduleRemoteSearch,
  cancelPendingSearch,
  amountInputRef,
  descriptionInputRef,
  receivedFromInputRef,
  notesInputRef,
}: SiteReceiptFormFieldsProps) {
  return (
    <View className="pt-xs">
      <FormField label="Amount (₹)" required error={errors.amount}>
        <TextField
          ref={amountInputRef}
          value={amount}
          onChangeText={(val) => {
            onAmountChange(val);
            clearFieldError('amount');
          }}
          placeholder="e.g. 50000"
          keyboardType="decimal-pad"
          returnKeyType="next"
          onSubmitEditing={() => descriptionInputRef.current?.focus()}
          autoFocus={!isEdit}
          editable={!saving}
          error={errors.amount}
          leftIcon={
            <AppIcon
              name="currency"
              size={IconSizes.md}
              tone={errors.amount ? 'error' : 'success'}
            />
          }
          containerClassName={errors.amount ? undefined : 'bg-success-bg'}
          className={amount.length > 0 ? 'font-semibold text-heading' : undefined}
        />
      </FormField>

      <FormField label="Date" required error={errors.date}>
        <DateField
          value={receiptDate}
          onChange={(d) => {
            onDateChange(d);
            clearFieldError('date');
          }}
          error={errors.date}
          disabled={saving}
        />
      </FormField>

      <FormField label="Description" required error={errors.description}>
        <AutocompleteField
          ref={descriptionInputRef}
          value={description}
          onChangeText={(val) => {
            onDescriptionChange(val);
            clearFieldError('description');
            scheduleRemoteSearch('description', val);
          }}
          placeholder="e.g. Owner Payment, Stage 1 Installment"
          suggestions={descriptionSuggestions}
          loadingSuggestions={suggestionsLoading || searchingField === 'description'}
          isOffline={isOffline}
          onSelectSuggestion={(selected) => {
            onDescriptionChange(selected);
            clearFieldError('description');
          }}
          onDismissSuggestions={cancelPendingSearch}
          editable={!saving}
          error={errors.description}
        />
      </FormField>

      <OptionalDetails
        title="Optional Receipt Details"
        initiallyOpen={isEdit && hasOptionalValues}
      >
        <FormField label="Received From" error={errors.partyName}>
          <AutocompleteField
            ref={receivedFromInputRef}
            value={receivedFrom}
            onChangeText={(val) => {
              onReceivedFromChange(val);
              scheduleRemoteSearch('supplier', val);
            }}
            placeholder="e.g. Client / Owner Name"
            suggestions={receivedFromSuggestions}
            loadingSuggestions={suggestionsLoading || searchingField === 'supplier'}
            isOffline={isOffline}
            onSelectSuggestion={onReceivedFromChange}
            onDismissSuggestions={cancelPendingSearch}
            leftIcon={<AppIcon name="party" size={IconSizes.md} tone="secondary" />}
            editable={!saving}
          />
        </FormField>

        <FormField label="Notes" className="mb-0">
          <TextField
            ref={notesInputRef}
            value={notes}
            onChangeText={onNotesChange}
            placeholder="Reference number or remarks..."
            multiline
            numberOfLines={3}
            editable={!saving}
          />
        </FormField>
      </OptionalDetails>
    </View>
  );
}
