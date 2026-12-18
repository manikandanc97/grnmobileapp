import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import {
  SiteForm,
  SiteFormHandle,
  SiteFormProps,
  SiteFormState,
} from '@/components/forms/SiteForm';
import { AppIcon } from '@/components/ui/AppIcon';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';
import { SiteRow } from '@/types/database';

export interface SiteFormModalProps {
  visible: boolean;
  mode: 'create' | 'edit';
  siteId?: string;
  initialData?: SiteFormProps['initialData'];
  onClose: () => void;
  onSuccess?: (site: SiteRow) => void;
}

const DEFAULT_FORM_STATE: SiteFormState = {
  isLoadingInitial: false,
  isSubmitting: false,
  canSubmit: false,
  hasUnsavedChanges: false,
};

export function SiteFormModal({
  visible,
  mode,
  siteId,
  initialData,
  onClose,
  onSuccess,
}: SiteFormModalProps) {
  const isEdit = mode === 'edit';
  const formRef = useRef<SiteFormHandle>(null);
  const [formState, setFormState] = useState<SiteFormState>(() => ({
    ...DEFAULT_FORM_STATE,
    isLoadingInitial: isEdit && !initialData,
  }));

  const effectiveFormState = visible
    ? formState
    : { ...DEFAULT_FORM_STATE, isLoadingInitial: false };

  const handleRequestClose = useCallback(() => {
    if (formRef.current) {
      formRef.current.cancel();
      return;
    }
    onClose();
  }, [onClose]);

  const handleSubmitPress = useCallback(() => {
    formRef.current?.submit();
  }, []);

  const isSubmitDisabled = !effectiveFormState.canSubmit;
  const showMutedDisabled = isSubmitDisabled && !effectiveFormState.isSubmitting;

  const footer = !effectiveFormState.isLoadingInitial ? (
    <View className="flex-row gap-smd">
      <Button
        title="Cancel"
        variant="outline"
        icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
        onPress={handleRequestClose}
        disabled={effectiveFormState.isSubmitting}
        className="flex-1"
      />
      <Button
        title={isEdit ? 'Save Changes' : 'Create Site'}
        variant="primary"
        icon={
          <AppIcon
            name="save"
            size={IconSizes.sm}
            tone={showMutedDisabled ? 'muted' : 'onPrimary'}
          />
        }
        onPress={handleSubmitPress}
        loading={effectiveFormState.isSubmitting}
        disabled={isSubmitDisabled}
        className={cn(
          'flex-1',
          showMutedDisabled && 'bg-surface-muted border border-border opacity-100',
        )}
        textClassName={showMutedDisabled ? 'text-muted' : undefined}
      />
    </View>
  ) : undefined;

  return (
    <BottomSheetModal
      visible={visible}
      title={isEdit ? 'Edit Site' : 'Create Site'}
      titleIcon={
        <AppIcon
          name={isEdit ? 'edit' : 'create'}
          size={IconSizes.md}
          tone="brand"
        />
      }
      subtitle={isEdit ? 'Update project details' : 'Enter project details'}
      onClose={handleRequestClose}
      closeAccessibilityLabel={isEdit ? 'Close edit site modal' : 'Close create site modal'}
      dismissible={!effectiveFormState.isSubmitting}
      dismissOnBackdropPress={!effectiveFormState.isSubmitting}
      confirmOnDismiss={effectiveFormState.hasUnsavedChanges}
      scrollable
      keyboardAware
      maxHeight="90%"
      scrollResetKey={visible ? `${mode}:${siteId ?? 'new'}` : 'closed'}
      footer={footer}
      testID="site-form-modal"
    >
      {visible ? (
        <SiteForm
          key={`${mode}:${siteId ?? 'new'}`}
          ref={formRef}
          mode={mode}
          siteId={siteId}
          initialData={initialData}
          onClose={onClose}
          onSuccess={onSuccess}
          onStateChange={setFormState}
        />
      ) : null}
    </BottomSheetModal>
  );
}
