import React, { ComponentRef, RefObject } from 'react';
import { TextInput, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
import { SelectField, SelectOption } from '@/components/ui/SelectField';
import { DateField } from '@/components/ui/DateField';
import {
  ExpenseCategory,
  type PaymentStatus,
  EXPENSE_CATEGORIES,
} from '@/lib/constants/expenses';

interface ExpenseFormFieldsProps {
  isEdit: boolean;
  lockSite: boolean;
  saving: boolean;
  sitesLoading: boolean;
  siteOptions: SelectOption[];
  title: string;
  onTitleChange: (v: string) => void;
  amount: string;
  onAmountChange: (v: string) => void;
  category: ExpenseCategory;
  onCategoryChange: (v: ExpenseCategory) => void;
  effectiveSiteId: string;
  onSiteChange: (v: string) => void;
  paymentStatus?: PaymentStatus;
  onPaymentStatusChange?: (v: PaymentStatus) => void;
  expenseDate: Date;
  onExpenseDateChange: (d: Date) => void;
  vendor: string;
  onVendorChange: (v: string) => void;
  reference: string;
  onReferenceChange: (v: string) => void;
  notes: string;
  onNotesChange: (v: string) => void;
  errors: Record<string, string>;
  clearFieldError: (field: string) => void;
  amountInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  vendorInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  referenceInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  notesInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
}

export function ExpenseFormFields({
  isEdit,
  lockSite,
  saving,
  sitesLoading,
  siteOptions,
  title,
  onTitleChange,
  amount,
  onAmountChange,
  category,
  onCategoryChange,
  effectiveSiteId,
  onSiteChange,
  expenseDate,
  onExpenseDateChange,
  vendor,
  onVendorChange,
  reference,
  onReferenceChange,
  notes,
  onNotesChange,
  errors,
  clearFieldError,
  amountInputRef,
  vendorInputRef,
  referenceInputRef,
  notesInputRef,
}: ExpenseFormFieldsProps) {
  const hasOptionalValues = Boolean(vendor.trim() || reference.trim() || notes.trim());
  const hasOptionalErrors = Boolean(errors.vendor || errors.reference || errors.notes);

  return (
    <View className="pt-xs">
      <FormField id="expense_date" label="Date" required>
        <DateField
          value={expenseDate}
          onChange={onExpenseDateChange}
          disabled={saving}
        />
      </FormField>

      <FormField id="title" label="Description" required error={errors.title}>
        <TextField
          id="title"
          placeholder="e.g. Cement, Sand, Electrical, JCB, Centring"
          value={title}
          onChangeText={(v) => {
            onTitleChange(v);
            clearFieldError('title');
          }}
          leftIcon={
            <AppIcon
              name="expense"
              size={IconSizes.md}
              tone={errors.title ? 'error' : 'secondary'}
            />
          }
          returnKeyType="next"
          nextFieldRef={amountInputRef}
          error={errors.title}
          editable={!saving}
        />
      </FormField>

      <FormField id="amount" label="Amount (₹)" required error={errors.amount}>
        <TextField
          ref={amountInputRef}
          id="amount"
          placeholder="0.00"
          keyboardType="decimal-pad"
          value={amount}
          onChangeText={(v) => {
            onAmountChange(v);
            clearFieldError('amount');
          }}
          leftIcon={
            <AppIcon
              name="currency"
              size={IconSizes.md}
              tone={errors.amount ? 'error' : 'brand'}
            />
          }
          containerClassName={errors.amount ? undefined : 'bg-brand-bg'}
          className={amount.length > 0 ? 'font-semibold text-heading' : undefined}
          error={errors.amount}
          editable={!saving}
        />
      </FormField>

      <FormField label="Category" required>
        <SelectField
          value={category}
          options={EXPENSE_CATEGORIES.map((c) => ({ label: c, value: c }))}
          onChange={(value) => onCategoryChange(value as ExpenseCategory)}
          placeholder="Select category"
          leftIcon={<AppIcon name="category" size={IconSizes.md} tone="secondary" />}
          disabled={saving}
        />
      </FormField>

      <FormField id="site" label="Assigned Site" required error={errors.site}>
        {(!isEdit || lockSite) ? (
          <TextField
            value={siteOptions.find((option) => option.value === effectiveSiteId)?.label || (sitesLoading ? 'Loading site...' : 'Selected site')}
            editable={false}
            leftIcon={<AppIcon name="site" size={IconSizes.md} tone="secondary" />}
          />
        ) : (
          <SelectField
            value={effectiveSiteId}
            options={siteOptions}
            onChange={(v) => {
              onSiteChange(v);
              clearFieldError('site');
            }}
            placeholder={sitesLoading ? 'Loading sites...' : 'Select a site'}
            leftIcon={<AppIcon name="site" size={IconSizes.md} tone="secondary" />}
            error={errors.site}
            disabled={saving}
          />
        )}
      </FormField>

      <OptionalDetails
        initiallyOpen={isEdit && hasOptionalValues}
        forceOpen={hasOptionalErrors}
        title="More details (optional)"
      >
        <FormField id="vendor" label="Supplier / Vendor (Optional)">
          <TextField
            ref={vendorInputRef}
            id="vendor"
            placeholder="e.g. Sri Lakshmi Traders"
            value={vendor}
            onChangeText={onVendorChange}
            leftIcon={<AppIcon name="supplier" size={IconSizes.md} tone="secondary" />}
            returnKeyType="next"
            nextFieldRef={referenceInputRef}
            editable={!saving}
          />
        </FormField>

        <FormField id="reference" label="Reference / Bill Number">
          <TextField
            ref={referenceInputRef}
            id="reference"
            placeholder="Invoice or receipt number"
            value={reference}
            onChangeText={onReferenceChange}
            leftIcon={<AppIcon name="quantity" size={IconSizes.md} tone="secondary" />}
            returnKeyType="next"
            nextFieldRef={notesInputRef}
            editable={!saving}
          />
        </FormField>

        <FormField id="notes" label="Notes" className="mb-0">
          <TextField
            ref={notesInputRef}
            id="notes"
            placeholder="Add any extra details or bill info..."
            multiline
            numberOfLines={4}
            value={notes}
            onChangeText={onNotesChange}
            editable={!saving}
          />
        </FormField>
      </OptionalDetails>
    </View>
  );
}
