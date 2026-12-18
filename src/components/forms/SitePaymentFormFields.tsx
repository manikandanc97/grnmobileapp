import React, { ComponentRef, RefObject } from 'react';
import { TextInput, View } from 'react-native';
import type { RankedSuggestion } from '@/lib/expenseSuggestions';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Text } from '@/components/primitives/text';
import { cn } from '@/lib/utils';
import type { SitePaymentKind } from '@/lib/sitePaymentForm';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
import { AutocompleteField } from '@/components/ui/AutocompleteField';
import { DateField } from '@/components/ui/DateField';
import { SelectField, type SelectOption } from '@/components/ui/SelectField';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { SegmentedControl } from '@/components/ui/SegmentedControl';

interface SitePaymentFormFieldsProps {
  isPaymentIn: boolean;
  isLabourAdvance: boolean;
  isOffline: boolean;
  kindLabel: string;
  saving: boolean;
  showSiteBanner: boolean;
  displaySiteName: string;
  sitesLoading: boolean;
  siteOptions: SelectOption[];
  workGroupOptions: SelectOption[];
  entryKind: SitePaymentKind;
  onEntryKindChange: (kind: SitePaymentKind) => void;
  effectiveSiteId: string;
  onSiteChange: (id: string) => void;
  paymentDate: Date;
  onDateChange: (d: Date) => void;
  description: string;
  onDescriptionChange: (v: string) => void;
  descriptionSuggestions: RankedSuggestion[];
  amount: string;
  onAmountChange: (v: string) => void;
  workGroup: string;
  onWorkGroupChange: (v: string) => void;
  partyName: string;
  onPartyNameChange: (v: string) => void;
  partySuggestions: RankedSuggestion[];
  notes: string;
  onNotesChange: (v: string) => void;
  errors: Record<string, string>;
  clearFieldError: (field: string) => void;
  suggestionsLoading: boolean;
  searchingField: string | null;
  scheduleRemoteSearch: (field: 'description' | 'supplier', query: string) => void;
  cancelPendingSearch: () => void;
  amountInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  partyInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
}

export function SitePaymentFormFields({
  isPaymentIn,
  isLabourAdvance,
  isOffline,
  kindLabel,
  saving,
  showSiteBanner,
  displaySiteName,
  sitesLoading,
  siteOptions,
  workGroupOptions,
  entryKind,
  onEntryKindChange,
  effectiveSiteId,
  onSiteChange,
  paymentDate,
  onDateChange,
  description,
  onDescriptionChange,
  descriptionSuggestions,
  amount,
  onAmountChange,
  workGroup,
  onWorkGroupChange,
  partyName,
  onPartyNameChange,
  partySuggestions,
  notes,
  onNotesChange,
  errors,
  clearFieldError,
  suggestionsLoading,
  searchingField,
  scheduleRemoteSearch,
  cancelPendingSearch,
  amountInputRef,
  partyInputRef,
}: SitePaymentFormFieldsProps) {
  return (
    <>
      <View
        className={cn(
          'flex-row items-center gap-smd border rounded-input px-md py-smd mb-smd',
          isPaymentIn ? 'bg-success-bg border-success' : 'bg-error-bg border-error',
        )}
      >
        <View
          className={cn(
            'w-9 h-9 rounded-sm items-center justify-center',
            isPaymentIn ? 'bg-success-bg' : 'bg-error-bg',
          )}
        >
          {isPaymentIn ? (
            <AppIcon name="cashIn" size={IconSizes.sm} tone="success" />
          ) : isLabourAdvance ? (
            <AppIcon name="hardHat" size={IconSizes.sm} tone="error" />
          ) : (
            <AppIcon name="cashOut" size={IconSizes.sm} tone="error" />
          )}
        </View>
        <View className="flex-1 gap-0.5">
          <Text variant="large" className={isPaymentIn ? 'text-success' : 'text-error'}>
            {kindLabel}
          </Text>
          <Text variant="muted" className="text-foreground-secondary">
            {isPaymentIn
              ? 'Increases Total In and Balance without adding expense cost.'
              : isLabourAdvance
                ? 'Increases Total Out and auto-deducts in Weekly Salary.'
                : 'Increases Total Out and decreases Balance without duplicating expenses.'}
          </Text>
        </View>
      </View>

      {!isPaymentIn ? (
        <View className="mb-smd">
          <SegmentedControl<'payment_out' | 'labour_advance'>
            variant="subtle"
            disabled={saving}
            value={entryKind === 'labour_advance' ? 'labour_advance' : 'payment_out'}
            onChange={onEntryKindChange}
            options={[
              {
                key: 'payment_out',
                label: 'Payment Out',
                icon: (active) => (
                  <AppIcon
                    name="cashOut"
                    size={IconSizes.sm}
                    tone={active ? 'brand' : 'secondary'}
                  />
                ),
              },
              {
                key: 'labour_advance',
                label: 'Labour Advance',
                icon: (active) => (
                  <AppIcon
                    name="advance"
                    size={IconSizes.sm}
                    tone={active ? 'brand' : 'secondary'}
                  />
                ),
              },
            ]}
          />
        </View>
      ) : null}

      {showSiteBanner ? (
        <View className="flex-row items-center gap-smd bg-brand-bg rounded-input px-md py-smd mb-smd">
          <View className="w-9 h-9 rounded-sm bg-surface items-center justify-center">
            <AppIcon name="site" size={IconSizes.md} tone="brand" />
          </View>
          <View className="flex-1 min-w-0">
            <Text variant="muted" className="text-foreground-secondary">
              Site
            </Text>
            <Text variant="large" className="text-heading" numberOfLines={1}>
              {displaySiteName}
            </Text>
          </View>
        </View>
      ) : (
        <FormField id="site" label="Site" required error={errors.site}>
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
        </FormField>
      )}

      <FormField id="date" label="Date" required error={errors.date}>
        <DateField
          value={paymentDate}
          onChange={(d) => {
            onDateChange(d);
            clearFieldError('date');
          }}
          error={errors.date}
          disabled={saving}
        />
      </FormField>

      <FormField id="description" label="Description" required error={errors.description}>
        <AutocompleteField
          id="description"
          placeholder={
            isPaymentIn
              ? 'e.g. Client Advance, Owner Deposit'
              : isLabourAdvance
                ? 'e.g. Mason Advance, Raju Advance'
                : 'e.g. Owner Transfer, Cash Withdrawal'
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
          nextFieldRef={amountInputRef}
          error={errors.description}
          editable={!saving}
        />
      </FormField>

      <FormField id="amount" label="Amount (₹)" required error={errors.amount}>
        <TextField
          ref={amountInputRef}
          id="amount"
          placeholder="0"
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
              tone={errors.amount ? 'error' : isPaymentIn ? 'success' : 'brand'}
            />
          }
          containerClassName={
            errors.amount ? undefined : isPaymentIn ? 'bg-success-bg' : 'bg-brand-bg'
          }
          className={amount.length > 0 ? 'font-semibold text-heading' : undefined}
          error={errors.amount}
          editable={!saving}
          returnKeyType="next"
          nextFieldRef={partyInputRef}
        />
      </FormField>

      {isLabourAdvance ? (
        <FormField id="workGroup" label="Work Group / Trade (Optional)">
          <SelectField
            value={workGroup}
            options={workGroupOptions}
            onChange={onWorkGroupChange}
            placeholder="General (Auto-match / All Trades)"
            leftIcon={<AppIcon name="hardHat" size={IconSizes.md} tone="secondary" />}
            disabled={saving}
          />
        </FormField>
      ) : null}

      <FormField
        id="partyName"
        label={isLabourAdvance ? 'Worker / Team Name (Optional)' : 'Party / Person Name (Optional)'}
      >
        <AutocompleteField
          ref={partyInputRef}
          id="partyName"
          placeholder={
            isPaymentIn
              ? 'e.g. Client Name, Rajesh'
              : isLabourAdvance
                ? 'e.g. Masonry, Raju'
                : 'e.g. Contractor, Rajesh'
          }
          value={partyName}
          suggestions={partySuggestions}
          loadingSuggestions={suggestionsLoading || searchingField === 'supplier'}
          isOffline={isOffline}
          onChangeText={(v) => {
            onPartyNameChange(v);
            scheduleRemoteSearch('supplier', v);
          }}
          onSelectSuggestion={onPartyNameChange}
          onDismissSuggestions={cancelPendingSearch}
          leftIcon={<AppIcon name="party" size={IconSizes.md} tone="secondary" />}
          editable={!saving}
        />
      </FormField>

      <OptionalDetails initiallyOpen={Boolean(notes.trim())} title="Notes (optional)">
        <FormField id="notes" label="Notes" className="mb-0">
          <TextField
            id="notes"
            placeholder="Add any extra reference or payment details..."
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
