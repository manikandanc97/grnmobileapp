import React from 'react';
import { View } from 'react-native';
import { CircleCheck } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { AppButton } from '@/components/ui/Button';
import { DialogModal } from '@/components/ui/DialogModal';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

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
  const theme = useTheme();

  return (
    <DialogModal visible={visible} onDismiss={onClose} testID={testID}>
      <View className="w-15 h-15 rounded-full bg-success-bg items-center justify-center self-center mb-md">
        {icon || <CircleCheck size={IconSizes.xl} color={theme.success} strokeWidth={2.4} />}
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
        fullWidth
      />
    </DialogModal>
  );
}
