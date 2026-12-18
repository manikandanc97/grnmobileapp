import React, { ComponentRef, RefObject } from 'react';
import { TextInput, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
import { SelectField, SelectOption } from '@/components/ui/SelectField';
import { DateField } from '@/components/ui/DateField';
import {
  ExpenseCategory,
  PaymentStatus,
  EXPENSE_CATEGORIES,
  PAYMENT_STATUSES,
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
  paymentStatus: PaymentStatus;
  onPaymentStatusChange: (v: PaymentStatus) => void;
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
  paymentStatus,
  onPaymentStatusChange,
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
  return (
    <View className="pt-xs">
      <FormField id="title" label="Expense Title" required error={errors.title}>
        <TextField
          id="title"
          placeholder="What is this expense for?"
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
          keyboardType="numeric"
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

      <FormField label="Payment Status">
        <SegmentedControl<PaymentStatus>
          variant="subtle"
          disabled={saving}
          value={paymentStatus}
          onChange={onPaymentStatusChange}
          options={PAYMENT_STATUSES.map((s) => ({
            key: s,
            label: s,
            icon: (active) => (
              <AppIcon
                name={s === 'Paid' ? 'success' : 'pending'}
                size={IconSizes.sm}
                tone={active ? (s === 'Paid' ? 'success' : 'warning') : 'secondary'}
              />
            ),
          }))}
        />
      </FormField>

      <FormField id="expense_date" label="Expense Date" required>
        <DateField
          value={expenseDate}
          onChange={onExpenseDateChange}
          disabled={saving}
        />
      </FormField>

      <OptionalDetails initiallyOpen={isEdit || Boolean(vendor || reference || notes)}>
        <FormField id="vendor" label="Vendor (Optional)">
          <TextField
            ref={vendorInputRef}
            id="vendor"
            placeholder="Who was paid?"
            value={vendor}
            onChangeText={onVendorChange}
            leftIcon={<AppIcon name="party" size={IconSizes.md} tone="secondary" />}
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
            placeholder="Add any additional details or invoice info..."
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
