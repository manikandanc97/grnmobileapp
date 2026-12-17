import { useCallback, useEffect, useRef } from 'react';
import { useNavigation } from 'expo-router';
import { appDialog } from '@/lib/appDialog';

export interface UseUnsavedChangesGuardOptions {
  hasUnsavedChanges: boolean;
  isSubmitting?: boolean;
  title?: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
}

/**
 * Prompts for confirmation before discarding unsaved form edits on Cancel,
 * header back, hardware back, or swipe-back navigation.
 */
export function useUnsavedChangesGuard({
  hasUnsavedChanges,
  isSubmitting = false,
  title = 'Discard Changes?',
  message = 'You have unsaved changes. Are you sure you want to leave?',
  confirmText = 'Discard',
  cancelText = 'Keep Editing',
}: UseUnsavedChangesGuardOptions) {
  const navigation = useNavigation();
  const bypassGuardRef = useRef(false);

  const allowNextNavigation = useCallback(() => {
    bypassGuardRef.current = true;
  }, []);

  const resetNavigationGuard = useCallback(() => {
    bypassGuardRef.current = false;
  }, []);

  const confirmDiscard = useCallback(
    (onDiscard: () => void) => {
      if (isSubmitting) return;
      if (!hasUnsavedChanges || bypassGuardRef.current) {
        bypassGuardRef.current = true;
        onDiscard();
        return;
      }

      appDialog.alert(
        title,
        message,
        [
          { text: cancelText, style: 'cancel' },
          {
            text: confirmText,
            style: 'destructive',
            onPress: () => {
              bypassGuardRef.current = true;
              onDiscard();
            },
          },
        ],
        'warning'
      );
    },
    [hasUnsavedChanges, isSubmitting, title, message, cancelText, confirmText]
  );

  useEffect(() => {
    const unsubscribe = (navigation as { addListener: Function }).addListener(
      'beforeRemove',
      (e: { preventDefault: () => void; data: { action: Parameters<typeof navigation.dispatch>[0] } }) => {
        if (!hasUnsavedChanges || isSubmitting || bypassGuardRef.current) {
          return;
        }

        e.preventDefault();
        appDialog.alert(
          title,
          message,
          [
            { text: cancelText, style: 'cancel' },
            {
              text: confirmText,
              style: 'destructive',
              onPress: () => {
                bypassGuardRef.current = true;
                navigation.dispatch(e.data.action);
              },
            },
          ],
          'warning'
        );
      }
    );

    return unsubscribe;
  }, [navigation, hasUnsavedChanges, isSubmitting, title, message, cancelText, confirmText]);

  return {
    confirmDiscard,
    allowNextNavigation,
    resetNavigationGuard,
  };
}
