import React from 'react';
import { View } from 'react-native';
import { Trash2 } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { AppButton } from '@/components/ui/Button';
import { DialogModal } from '@/components/ui/DialogModal';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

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
  const theme = useTheme();

  return (
    <DialogModal
      visible={visible}
      onDismiss={onCancel}
      dismissable={!loading}
      testID={testID}
    >
      <View className="w-15 h-15 rounded-full bg-error-bg items-center justify-center self-center mb-md">
        <Trash2 size={IconSizes.xl} color={theme.error} strokeWidth={2.2} />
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
          className="flex-1"
        />
        <AppButton
          testID={`${testID}-confirm-button`}
          title={confirmText}
          variant="destructive"
          onPress={onConfirm}
          loading={loading}
          disabled={loading}
          className="flex-1"
        />
      </View>
    </DialogModal>
  );
}
