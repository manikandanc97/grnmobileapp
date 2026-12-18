import React, { ComponentRef, forwardRef, useImperativeHandle, useRef } from 'react';
import { TextInput, View } from 'react-native';
import { SiteStatus, SiteType } from '@/types/dashboard';
import { SiteRow } from '@/types/database';
import { useSiteForm, type SiteFormState } from '@/hooks/sites/useSiteForm';
import { SiteImageActionSheet } from '@/components/sites/SiteImageActionSheet';
import { SiteFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SiteFormFields } from '@/components/forms/SiteFormFields';

export interface SiteFormHandle {
  submit: () => void;
  cancel: () => void;
}

export type { SiteFormState };

export interface SiteFormProps {
  mode: 'create' | 'edit';
  siteId?: string;
  initialData?: {
    name?: string;
    location?: string;
    type?: SiteType;
    status?: SiteStatus;
    startDate?: string;
    expectedCompletion?: string;
    budget?: string;
    coverImagePath?: string | null;
  };
  onSuccess?: (site: SiteRow) => void;
  onClose?: () => void;
  onStateChange?: (state: SiteFormState) => void;
}

export const SiteForm = forwardRef<SiteFormHandle, SiteFormProps>(function SiteForm(
  { mode, siteId, initialData, onSuccess, onClose, onStateChange },
  ref,
) {
  const locationInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const budgetInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const form = useSiteForm({
    mode,
    siteId,
    initialData,
    onSuccess,
    onClose,
    onStateChange,
  });

  useImperativeHandle(
    ref,
    () => ({
      submit: () => {
        void form.handleSubmit();
      },
      cancel: form.handleCancel,
    }),
    [form],
  );

  if (form.isLoadingInitial) {
    return (
      <View className="py-sm">
        <SiteFormSkeleton />
      </View>
    );
  }

  return (
    <View className="pt-xs">
      <SiteFormFields
        isEdit={form.isEdit}
        isSubmitting={form.isSubmitting}
        uploadingPhoto={form.uploadingPhoto}
        existingCoverPath={form.existingCoverPath}
        pendingLocalUri={form.pendingLocalUri}
        removeRequested={form.removeRequested}
        onOpenPhotoSheet={() => form.setPhotoSheetVisible(true)}
        name={form.name}
        onNameChange={form.setName}
        location={form.location}
        onLocationChange={form.setLocation}
        projectType={form.projectType}
        onProjectTypeChange={form.setProjectType}
        projectStatus={form.projectStatus}
        onProjectStatusChange={form.setProjectStatus}
        startDate={form.startDate}
        onStartDateChange={form.setStartDate}
        expectedCompletion={form.expectedCompletion}
        onExpectedCompletionChange={form.setExpectedCompletion}
        parsedStartDate={form.parsedStartDate}
        parsedExpectedCompletion={form.parsedExpectedCompletion}
        budget={form.budget}
        onBudgetChange={form.setBudget}
        errors={form.errors}
        clearFieldError={form.clearFieldError}
        onSubmitEditingBudget={() => void form.handleSubmit()}
        locationInputRef={locationInputRef}
        budgetInputRef={budgetInputRef}
      />

      <SuccessDialog
        visible={form.showSuccess}
        title={form.savedLocally ? 'Saved Locally' : form.isEdit ? 'Changes Saved' : 'Site Created'}
        message={
          form.savedLocally
            ? `"${form.savedSiteName || 'Site'}" has been saved to this device and will sync automatically once an internet connection is available.`
            : form.isEdit
              ? `"${form.savedSiteName || 'Site'}" has been successfully updated.`
              : `"${form.savedSiteName || 'Site'}" has been successfully created.`
        }
        buttonText="Done"
        onClose={form.handleSuccessClose}
      />

      <ErrorDialog
        visible={Boolean(form.errorDialogMessage)}
        message={form.errorDialogMessage || 'Something went wrong.'}
        onClose={form.dismissErrorDialog}
        onRetry={form.errorKind === 'submit' ? () => void form.handleSubmit() : undefined}
      />

      <SiteImageActionSheet
        visible={form.photoSheetVisible}
        hasImage={Boolean(form.pendingLocalUri || (!form.removeRequested && form.existingCoverPath))}
        onClose={() => form.setPhotoSheetVisible(false)}
        onTakePhoto={() => form.handlePickPhoto('camera')}
        onChooseGallery={() => form.handlePickPhoto('gallery')}
        onRemovePhoto={() => {
          form.setPhotoSheetVisible(false);
          form.setShowRemovePhotoConfirm(true);
        }}
      />

      <ConfirmDeleteDialog
        visible={form.showRemovePhotoConfirm}
        title="Remove Site Photo?"
        message="This will remove the cover photo for this site."
        confirmText="Remove"
        onConfirm={form.confirmRemovePhoto}
        onCancel={() => form.setShowRemovePhotoConfirm(false)}
      />
    </View>
  );
});
