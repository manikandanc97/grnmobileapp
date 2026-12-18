import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { AppButton } from '@/components/ui/Button';
import { DialogModal } from '@/components/ui/DialogModal';
import { IconSizes } from '@/constants/theme';

export interface ErrorDialogProps {
  visible: boolean;
  title?: string;
  message: string;
  closeText?: string;
  retryText?: string;
  onClose: () => void;
  onRetry?: () => void;
  testID?: string;
}

export function ErrorDialog({
  visible,
  title = 'Something went wrong',
  message,
  closeText = 'Close',
  retryText = 'Try Again',
  onClose,
  onRetry,
  testID = 'error-dialog',
}: ErrorDialogProps) {
  const handleRetry = () => {
    onClose();
    onRetry?.();
  };

  return (
    <DialogModal visible={visible} onDismiss={onClose} testID={testID}>
      <View className="w-15 h-15 rounded-full bg-error-bg items-center justify-center self-center mb-md">
        <AppIcon name="error" size={IconSizes.xl} tone="error" />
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
          testID={`${testID}-close-button`}
          title={closeText}
          variant="secondary"
          onPress={onClose}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="default" />}
          className="flex-1"
        />
        {onRetry ? (
          <AppButton
            testID={`${testID}-retry-button`}
            title={retryText}
            variant="primary"
            onPress={handleRetry}
            icon={<AppIcon name="refresh" size={IconSizes.sm} tone="onPrimary" />}
            className="flex-1"
          />
        ) : null}
      </View>
    </DialogModal>
  );
}
