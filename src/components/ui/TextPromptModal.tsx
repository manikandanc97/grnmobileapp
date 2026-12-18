import React, { useState } from 'react';
import { View } from 'react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { DialogModal } from '@/components/ui/DialogModal';
import { IconSizes } from '@/constants/theme';
import { TextField } from '@/components/ui/TextField';

export interface TextPromptModalProps {
  visible: boolean;
  title: string;
  message?: string;
  placeholder?: string;
  initialValue?: string;
  confirmText?: string;
  cancelText?: string;
  maxLength?: number;
  validate?: (value: string) => string | null;
  onConfirm: (value: string) => void | Promise<void>;
  onCancel: () => void;
}

function PromptBody({
  title,
  message,
  placeholder,
  initialValue = '',
  confirmText = 'Add',
  cancelText = 'Cancel',
  maxLength = 40,
  validate,
  onConfirm,
  onCancel,
}: Omit<TextPromptModalProps, 'visible'>) {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    if (submitting) return;
    const trimmed = value.trim();
    if (validate) {
      const validationError = validate(trimmed);
      if (validationError) {
        setError(validationError);
        return;
      }
    } else if (!trimmed) {
      setError('Please enter a value.');
      return;
    }

    setSubmitting(true);
    try {
      await onConfirm(trimmed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View className="gap-sm">
      <Text variant="h4" className="text-heading" accessibilityRole="header">
        {title}
      </Text>
      {message ? (
        <Text variant="default" className="text-foreground-secondary mb-xs">
          {message}
        </Text>
      ) : null}
      <TextField
        value={value}
        onChangeText={(text) => {
          setValue(text);
          if (error) setError(null);
        }}
        placeholder={placeholder}
        maxLength={maxLength}
        autoFocus
        error={error || undefined}
        returnKeyType="done"
        onSubmitEditing={() => {
          void handleConfirm();
        }}
      />
      {error ? (
        <Text variant="muted" className="text-error">
          {error}
        </Text>
      ) : null}
      <View className="flex-row gap-sm mt-sm">
        <Button
          title={cancelText}
          variant="secondary"
          onPress={onCancel}
          disabled={submitting}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="default" />}
          className="flex-1"
        />
        <Button
          title={confirmText}
          variant="primary"
          onPress={() => {
            void handleConfirm();
          }}
          loading={submitting}
          disabled={submitting}
          icon={<AppIcon name="confirm" size={IconSizes.sm} tone="onPrimary" />}
          className="flex-1"
        />
      </View>
    </View>
  );
}

export function TextPromptModal(props: TextPromptModalProps) {
  return (
    <DialogModal
      visible={props.visible}
      onDismiss={props.onCancel}
    >
      {props.visible ? <PromptBody {...props} /> : null}
    </DialogModal>
  );
}
