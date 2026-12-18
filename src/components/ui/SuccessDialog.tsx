import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { AppButton } from '@/components/ui/Button';
import { DialogModal } from '@/components/ui/DialogModal';
import { IconSizes } from '@/constants/theme';

export interface SuccessDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  buttonText?: string;
  onClose: () => void;
  icon?: React.ReactNode;
  testID?: string;
}

export function SuccessDialog({
  visible,
  title,
  message,
  buttonText = 'Done',
  onClose,
  icon,
  testID = 'success-dialog',
}: SuccessDialogProps) {
  return (
    <DialogModal visible={visible} onDismiss={onClose} testID={testID}>
      <View className="w-15 h-15 rounded-full bg-success-bg items-center justify-center self-center mb-md">
        {icon || <AppIcon name="success" size={IconSizes.xl} tone="success" />}
      </View>

      <Text
        variant="h4"
        className="text-heading text-center mb-xs"
        accessibilityRole="header"
      >
        {title}
      </Text>

      {message ? (
        <Text
          variant="default"
          className="text-foreground-secondary text-center mb-lg"
          accessibilityRole="text"
        >
          {message}
        </Text>
      ) : (
        <View className="mb-md" />
      )}

      <AppButton
        testID={`${testID}-confirm-button`}
        title={buttonText}
        variant="primary"
        onPress={onClose}
        icon={<AppIcon name="confirm" size={IconSizes.sm} tone="onPrimary" />}
        fullWidth
      />
    </DialogModal>
  );
}
