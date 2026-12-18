import React, { ComponentRef, RefObject } from 'react';
import { TextInput, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Text } from '@/components/primitives/text';
import { MaterialCategory, MaterialUnit, MaterialStatus } from '@/types/dashboard';
import { Money } from '@/components/ui/Money';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
import { SelectField, SelectOption } from '@/components/ui/SelectField';
import { DateField } from '@/components/ui/DateField';
import { Button } from '@/components/ui/Button';

const MATERIAL_STATUSES: MaterialStatus[] = [
  'Available',
  'Low Stock',
  'Pending',
  'Out of Stock',
];

interface MaterialFormFieldsProps {
  isEdit: boolean;
  isSaving: boolean;
  sitesLoading: boolean;
  lockSite: boolean;
  hasInitialSiteId: boolean;
  name: string;
  onNameChange: (v: string) => void;
  category: MaterialCategory;
  onCategoryChange: (v: MaterialCategory) => void;
  unit: MaterialUnit;
  onUnitChange: (v: MaterialUnit) => void;
  effectiveSiteId: string;
  onSiteChange: (v: string) => void;
  status: MaterialStatus;
  onStatusChange: (v: MaterialStatus) => void;
  quantity: string;
  onQuantityChange: (v: string) => void;
  unitPrice: string;
  onUnitPriceChange: (v: string) => void;
  totalCost: number;
  used: string;
  onUsedChange: (v: string) => void;
  purchaseDate: Date;
  onPurchaseDateChange: (d: Date) => void;
  supplier: string;
  onSupplierChange: (v: string) => void;
  notes: string;
  onNotesChange: (v: string) => void;
  siteOptions: SelectOption[];
  categoryOptions: SelectOption[];
  unitOptions: SelectOption[];
  errors: Record<string, string>;
  clearFieldError: (field: string) => void;
  onAddCategory: () => void;
  onDeleteCategory: (cat: string) => void;
  onOpenCreateSite: () => void;
  quantityInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  usedInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  supplierInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  notesInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
}

export function MaterialFormFields({
  isEdit,
  isSaving,
  sitesLoading,
  lockSite,
  hasInitialSiteId,
  name,
  onNameChange,
  category,
  onCategoryChange,
  unit,
  onUnitChange,
  effectiveSiteId,
  onSiteChange,
  status,
  onStatusChange,
  quantity,
  onQuantityChange,
  unitPrice,
  onUnitPriceChange,
  totalCost,
  used,
  onUsedChange,
  purchaseDate,
  onPurchaseDateChange,
  supplier,
  onSupplierChange,
  notes,
  onNotesChange,
  siteOptions,
  categoryOptions,
  unitOptions,
  errors,
  clearFieldError,
  onAddCategory,
  onDeleteCategory,
  onOpenCreateSite,
  quantityInputRef,
  usedInputRef,
  supplierInputRef,
  notesInputRef,
}: MaterialFormFieldsProps) {
  return (
    <View className="pt-xs">
      <FormField id="name" label="Material Name" required error={errors.name}>
        <TextField
          id="name"
          placeholder="e.g. Ramco Cement Grade 43"
          value={name}
          onChangeText={(v) => {
            onNameChange(v);
            clearFieldError('name');
          }}
          leftIcon={
            <AppIcon
              name="materials"
              size={IconSizes.md}
              tone={errors.name ? 'error' : 'secondary'}
            />
          }
          error={errors.name}
          returnKeyType="next"
          editable={!isSaving}
        />
      </FormField>

      <View className="flex-row gap-smd mb-smd">
        <View className="flex-1">
          <FormField id="category" label="Category" required error={errors.category} className="mb-0">
            <SelectField
              value={category}
              options={categoryOptions}
              onChange={(v) => {
                onCategoryChange(v as MaterialCategory);
                clearFieldError('category');
              }}
              placeholder="Select Category"
              onAddOption={onAddCategory}
              onDeleteOption={onDeleteCategory}
              manageLabel="Add Category"
              error={errors.category}
              disabled={isSaving}
            />
          </FormField>
        </View>

        <View className="flex-1">
          <FormField id="unit" label="Unit" required error={errors.unit} className="mb-0">
            <SelectField
              value={unit}
              options={unitOptions}
              onChange={(v) => {
                onUnitChange(v as MaterialUnit);
                clearFieldError('unit');
              }}
              placeholder="Select Unit"
              error={errors.unit}
              disabled={isSaving}
            />
          </FormField>
        </View>
      </View>

      <FormField id="siteId" label="Site" required error={errors.siteId}>
        {((!isEdit && hasInitialSiteId) || lockSite) ? (
          <TextField
            value={siteOptions.find((option) => option.value === effectiveSiteId)?.label || (sitesLoading ? 'Loading site...' : 'Selected site')}
            editable={false}
            leftIcon={<AppIcon name="site" size={IconSizes.md} tone="secondary" />}
          />
        ) : !sitesLoading && siteOptions.length === 0 ? (
          <View className="gap-sm">
            <Text variant="small" className="text-foreground-secondary">
              No active sites available. Create an active site before adding materials.
            </Text>
            <Button
              title="Create Site"
              variant="outline"
              icon={<AppIcon name="create" size={IconSizes.sm} tone="brand" />}
              onPress={onOpenCreateSite}
            />
          </View>
        ) : (
          <SelectField
            value={effectiveSiteId}
            options={siteOptions}
            onChange={(v) => {
              onSiteChange(v);
              clearFieldError('siteId');
            }}
            placeholder={sitesLoading ? 'Loading sites...' : 'Select Site'}
            leftIcon={<AppIcon name="site" size={IconSizes.md} tone="secondary" />}
            error={errors.siteId}
            disabled={isSaving}
          />
        )}
      </FormField>

      {isEdit ? (
        <FormField label="Inventory Status">
          <SegmentedControl<MaterialStatus>
            variant="subtle"
            disabled={isSaving}
            value={status}
            onChange={onStatusChange}
            options={MATERIAL_STATUSES.map((st) => ({
              key: st,
              label: st,
            }))}
          />
        </FormField>
      ) : null}

      <View className="flex-row gap-smd mb-smd">
        <View className="flex-1">
          <FormField id="quantity" label="Total Stock" required error={errors.quantity} className="mb-0">
            <TextField
              ref={quantityInputRef}
              id="quantity"
              placeholder="0.00"
              keyboardType="numeric"
              value={quantity}
              onChangeText={(v) => {
                onQuantityChange(v);
                clearFieldError('quantity');
              }}
              leftIcon={
                <AppIcon
                  name="quantity"
                  size={IconSizes.md}
                  tone={errors.quantity ? 'error' : 'secondary'}
                />
              }
              returnKeyType="next"
              nextFieldRef={isEdit ? usedInputRef : undefined}
              error={errors.quantity}
              editable={!isSaving}
            />
          </FormField>
        </View>

        <View className="flex-1">
          <FormField id="unitPrice" label="Unit Price (₹)" error={errors.unitPrice} className="mb-0">
            <TextField
              id="unitPrice"
              placeholder="0.00"
              keyboardType="numeric"
              value={unitPrice}
              onChangeText={(v) => {
                onUnitPriceChange(v);
                clearFieldError('unitPrice');
              }}
              leftIcon={
                <AppIcon
                  name="currency"
                  size={IconSizes.md}
                  tone={errors.unitPrice ? 'error' : 'brand'}
                />
              }
              containerClassName={errors.unitPrice ? undefined : 'bg-brand-bg'}
              className={unitPrice.length > 0 ? 'font-semibold text-heading' : undefined}
              returnKeyType="next"
              nextFieldRef={isEdit ? usedInputRef : supplierInputRef}
              error={errors.unitPrice}
              editable={!isSaving}
            />
          </FormField>
        </View>
      </View>

      <View className="flex-row justify-between items-center bg-brand-bg border border-border-subtle px-md py-smd rounded-input mb-smd">
        <Text variant="default" className="text-form-label text-foreground-secondary">
          Total Cost
        </Text>
        <Money amount={totalCost} className="text-financial-large text-brand" />
      </View>

      {isEdit ? (
        <FormField id="used" label="Used Quantity" error={errors.used}>
          <TextField
            ref={usedInputRef}
            id="used"
            placeholder="0.00"
            keyboardType="numeric"
            value={used}
            onChangeText={(v) => {
              onUsedChange(v);
              clearFieldError('used');
            }}
            leftIcon={
              <AppIcon
                name="stockOut"
                size={IconSizes.md}
                tone={errors.used ? 'error' : 'secondary'}
              />
            }
            returnKeyType="next"
            error={errors.used}
            editable={!isSaving}
          />
        </FormField>
      ) : null}

      <FormField id="purchaseDate" label="Purchase Date">
        <DateField
          value={purchaseDate}
          onChange={onPurchaseDateChange}
          disabled={isSaving}
        />
      </FormField>

      <OptionalDetails initiallyOpen={isEdit || Boolean(supplier || notes)}>
        <FormField id="supplier" label="Supplier">
          <TextField
            ref={supplierInputRef}
            id="supplier"
            placeholder="Supplier Name"
            value={supplier}
            onChangeText={onSupplierChange}
            leftIcon={<AppIcon name="supplier" size={IconSizes.md} tone="secondary" />}
            returnKeyType="next"
            nextFieldRef={notesInputRef}
            editable={!isSaving}
          />
        </FormField>

        <FormField id="notes" label="Notes" className="mb-0">
          <TextField
            ref={notesInputRef}
            id="notes"
            placeholder="Any additional notes or specifications..."
            multiline
            numberOfLines={4}
            value={notes}
            onChangeText={onNotesChange}
            editable={!isSaving}
          />
        </FormField>
      </OptionalDetails>
    </View>
  );
}
