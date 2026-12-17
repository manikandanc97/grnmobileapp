import React from 'react';
import { View } from 'react-native';
import { AlertCircle } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { AppButton } from '@/components/ui/Button';
import { DialogModal } from '@/components/ui/DialogModal';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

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
  const theme = useTheme();

  const handleRetry = () => {
    onClose();
    onRetry?.();
  };

  return (
    <DialogModal visible={visible} onDismiss={onClose} testID={testID}>
      <View className="w-14 h-14 rounded-full bg-error-bg items-center justify-center self-center mb-md">
        <AlertCircle size={IconSizes.lg + 4} color={theme.error} strokeWidth={2.2} />
      </View>

      <Text
        variant="h4"
        className="text-heading text-center mb-sm"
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

      <View className="flex-row gap-sm">
        <AppButton
          testID={`${testID}-close-button`}
          title={closeText}
          variant="secondary"
          onPress={onClose}
          className="flex-1"
        />
        {onRetry ? (
          <AppButton
            testID={`${testID}-retry-button`}
            title={retryText}
            variant="primary"
            onPress={handleRetry}
            className="flex-1"
          />
        ) : null}
      </View>
    </DialogModal>
  );
}
