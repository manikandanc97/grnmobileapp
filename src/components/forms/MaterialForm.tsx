import React, { ComponentRef, useRef } from 'react';
import { TextInput } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';
import { CreateMaterialParams } from '@/services/materials';
import { validateCategoryName } from '@/hooks/useMasterData';
import { useMaterialForm } from '@/hooks/materials/useMaterialForm';
import { MaterialItem } from '@/types/dashboard';
import { FormScreen } from '@/components/ui/FormScreen';
import { MaterialFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { Button } from '@/components/ui/Button';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { TextPromptModal } from '@/components/ui/TextPromptModal';
import { SiteFormModal } from '@/components/sites/SiteFormModal';
import { EmptyState } from '@/components/ui/EmptyState';
import { MaterialFormFields } from '@/components/forms/MaterialFormFields';

export interface MaterialFormProps {
  mode: 'create' | 'edit';
  materialId?: string;
  lockSite?: boolean;
  initialData?: Partial<CreateMaterialParams & { purchaseDate?: Date; supplier?: string; notes?: string }>;
  onSuccess?: (material: MaterialItem) => void;
}

export function MaterialForm({
  mode,
  materialId,
  lockSite = false,
  initialData,
  onSuccess,
}: MaterialFormProps) {
  const quantityInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const usedInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const supplierInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const notesInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const form = useMaterialForm({ mode, materialId, initialData, onSuccess });

  if (form.isLoadingInitial) {
    return (
      <FormScreen
        title="Edit Material"
        subtitle="Update the stock or purchase details."
        showBack
        fallback="/(app)/materials"
      >
        <MaterialFormSkeleton />
      </FormScreen>
    );
  }

  if (form.isEdit && form.notFound) {
    return (
      <FormScreen
        title="Material Not Found"
        subtitle="This material record is no longer available."
        showBack
        fallback="/(app)/materials"
      >
        <EmptyState
          title="Material not found"
          description="It may have been deleted or belongs to a removed site."
          actionLabel="Go Back"
          onAction={form.navigateBack}
        />
      </FormScreen>
    );
  }

  const showMutedDisabled = form.isSubmitDisabled && !form.isSaving;

  return (
    <FormScreen
      title={form.isEdit ? 'Edit Material' : 'Add Material'}
      subtitle={
        form.isEdit
          ? 'Update the stock or purchase details.'
          : 'Choose a site and enter the material quantity.'
      }
      showBack
      onBack={form.handleCancel}
      fallback="/(app)/materials"
      bottomBar={
        <BottomActionBar>
          <Button
            title="Cancel"
            variant="outline"
            icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
            onPress={form.handleCancel}
            disabled={form.isSaving}
            className="flex-1"
          />
          <Button
            title={form.isEdit ? 'Save Changes' : 'Save Material'}
            variant="primary"
            icon={
              <AppIcon
                name="save"
                size={IconSizes.sm}
                tone={showMutedDisabled ? 'muted' : 'onPrimary'}
              />
            }
            onPress={form.handleSave}
            loading={form.isSaving}
            disabled={form.isSubmitDisabled}
            className={cn(
              'flex-1',
              showMutedDisabled && 'bg-surface-muted border border-border opacity-100',
            )}
            textClassName={showMutedDisabled ? 'text-muted' : undefined}
          />
        </BottomActionBar>
      }
    >
      <MaterialFormFields
        isEdit={form.isEdit}
        isSaving={form.isSaving}
        sitesLoading={form.sitesLoading}
        lockSite={lockSite}
        hasInitialSiteId={Boolean(initialData?.site_id)}
        name={form.name}
        onNameChange={form.setName}
        category={form.category}
        onCategoryChange={form.setCategory}
        unit={form.unit}
        onUnitChange={form.setUnit}
        effectiveSiteId={form.effectiveSiteId}
        onSiteChange={form.setSiteId}
        status={form.status}
        onStatusChange={form.setStatus}
        quantity={form.quantity}
        onQuantityChange={form.setQuantity}
        unitPrice={form.unitPrice}
        onUnitPriceChange={form.setUnitPrice}
        totalCost={form.totalCost}
        used={form.used}
        onUsedChange={form.setUsed}
        purchaseDate={form.purchaseDate}
        onPurchaseDateChange={form.setPurchaseDate}
        supplier={form.supplier}
        onSupplierChange={form.setSupplier}
        notes={form.notes}
        onNotesChange={form.setNotes}
        siteOptions={form.siteOptions}
        categoryOptions={form.categoryOptions}
        unitOptions={form.unitOptions}
        errors={form.errors}
        clearFieldError={form.clearFieldError}
        onAddCategory={() => form.setShowAddCategoryModal(true)}
        onDeleteCategory={form.handleDeleteCategory}
        onOpenCreateSite={() => form.setShowCreateSiteModal(true)}
        quantityInputRef={quantityInputRef}
        usedInputRef={usedInputRef}
        supplierInputRef={supplierInputRef}
        notesInputRef={notesInputRef}
      />

      <SuccessDialog
        visible={form.showSuccess}
        title={form.savedLocally ? 'Saved Locally' : form.isEdit ? 'Changes Saved' : 'Material Added'}
        message={
          form.savedLocally
            ? `"${form.savedMaterialName || 'Material'}" has been saved to this device and will sync automatically once an internet connection is available.`
            : form.isEdit
              ? `"${form.savedMaterialName || 'Material'}" has been updated.`
              : `"${form.savedMaterialName || 'Material'}" has been successfully added.`
        }
        buttonText="Done"
        onClose={form.handleSuccessClose}
      />

      <ErrorDialog
        visible={Boolean(form.errorDialogMessage)}
        message={form.errorDialogMessage || 'Something went wrong.'}
        onClose={form.dismissErrorDialog}
        onRetry={form.errorKind === 'save' ? form.handleSave : undefined}
      />

      <TextPromptModal
        visible={form.showAddCategoryModal}
        title="New Category"
        message="Enter a custom material category name:"
        placeholder="e.g. Waterproofing"
        confirmText="Add"
        validate={(val) => {
          const res = validateCategoryName(val, form.categories);
          return res.valid ? null : (res.error || 'Invalid category name.');
        }}
        onConfirm={form.handleConfirmAddCategory}
        onCancel={() => form.setShowAddCategoryModal(false)}
      />

      <SiteFormModal
        visible={form.showCreateSiteModal}
        mode="create"
        onClose={() => form.setShowCreateSiteModal(false)}
        onSuccess={(createdSite) => {
          form.setSiteId(createdSite.id);
          form.clearFieldError('siteId');
        }}
      />
    </FormScreen>
  );
}
