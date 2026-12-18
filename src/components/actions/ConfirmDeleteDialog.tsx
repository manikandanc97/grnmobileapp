import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { AppButton } from '@/components/ui/Button';
import { DialogModal } from '@/components/ui/DialogModal';
import { IconSizes } from '@/constants/theme';

export interface ConfirmDeleteDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
}

export function ConfirmDeleteDialog({
  visible,
  title,
  message,
  confirmText = 'Delete',
  cancelText = 'Cancel',
  loading = false,
  onConfirm,
  onCancel,
  testID = 'confirm-delete-dialog',
}: ConfirmDeleteDialogProps) {
  return (
    <DialogModal
      visible={visible}
      onDismiss={onCancel}
      dismissable={!loading}
      testID={testID}
    >
      <View className="w-15 h-15 rounded-full bg-error-bg items-center justify-center self-center mb-md">
        <AppIcon name="delete" size={IconSizes.xl} tone="error" />
      </View>

      <Text
        variant="h4"
        className="text-heading text-center mb-xs"
        accessibilityRole="header"
      >
        {title}
      </Text>

      <Text
        variant="default"
        className="text-foreground-secondary text-center mb-lg"
        accessibilityRole="text"
      >
        {message}
      </Text>

      <View className="flex-row gap-smd">
        <AppButton
          testID={`${testID}-cancel-button`}
          title={cancelText}
          variant="secondary"
          onPress={onCancel}
          disabled={loading}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="default" />}
          className="flex-1"
        />
        <AppButton
          testID={`${testID}-confirm-button`}
          title={confirmText}
          variant="destructive"
          onPress={onConfirm}
          loading={loading}
          disabled={loading}
          icon={<AppIcon name="delete" size={IconSizes.sm} tone="onPrimary" />}
          className="flex-1"
        />
      </View>
    </DialogModal>
  );
}
