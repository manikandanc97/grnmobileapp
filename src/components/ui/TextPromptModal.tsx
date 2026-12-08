import React, { useState } from 'react';
import { Modal, View, Text, StyleSheet, Pressable } from 'react-native';
import { Colors, Shadows, Spacing, Typography } from '@/constants/theme';
import { UiStyles } from '@/constants/uiStyles';
import { TextField } from '@/components/ui/TextField';
import { Button } from '@/components/ui/Button';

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
    <Pressable style={styles.backdrop} onPress={onCancel}>
      <Pressable style={styles.card} onPress={() => {}}>
        <Text style={styles.title}>{title}</Text>
        {message ? <Text style={styles.message}>{message}</Text> : null}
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
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <View style={styles.actions}>
          <Button
            title={cancelText}
            variant="secondary"
            onPress={onCancel}
            disabled={submitting}
            style={styles.actionBtn}
          />
          <Button
            title={confirmText}
            variant="primary"
            onPress={() => {
              void handleConfirm();
            }}
            loading={submitting}
            disabled={submitting}
            style={styles.actionBtn}
          />
        </View>
      </Pressable>
    </Pressable>
  );
}

export function TextPromptModal(props: TextPromptModalProps) {
  return (
    <Modal visible={props.visible} transparent animationType="fade" statusBarTranslucent onRequestClose={props.onCancel}>
      {props.visible ? <PromptBody {...props} /> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  card: {
    ...UiStyles.card,
    width: '100%',
    maxWidth: 400,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...Shadows.lg,
  },
  title: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  message: {
    ...Typography.body,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.xs,
  },
  errorText: {
    ...Typography.caption,
    color: Colors.light.error,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  actionBtn: {
    flex: 1,
  },
});
