import { useCallback, useEffect, useRef } from 'react';
import { AppState, BackHandler, Keyboard, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { appDialog } from '@/lib/appDialog';
import { doubleBackExit } from '@/lib/doubleBackExit';

export interface UseDoubleBackToExitOptions {
  enabled?: boolean;
  isBlocked?: boolean;
}

/**
 * Focus-scoped Android Double Back to Exit handler for root screens (Home & Login).
 * Only intercepts hardware back / gesture back when the screen is focused and
 * no higher-priority overlay, dialog, keyboard, or security lock is active.
 */
export function useDoubleBackToExit({
  enabled = true,
  isBlocked = false,
}: UseDoubleBackToExitOptions = {}): void {
  const isBlockedRef = useRef(isBlocked);

  useEffect(() => {
    isBlockedRef.current = isBlocked;
    if (isBlocked || !enabled) {
      doubleBackExit.reset({ dismissToast: true });
    }
  }, [isBlocked, enabled]);

  useFocusEffect(
    useCallback(() => {
      doubleBackExit.reset({ dismissToast: true });

      if (!enabled || Platform.OS !== 'android') {
        return () => {
          doubleBackExit.reset({ dismissToast: true });
        };
      }

      const appStateSub = AppState.addEventListener('change', () => {
        doubleBackExit.reset({ dismissToast: true });
      });

      const keyboardShowSub = Keyboard.addListener('keyboardDidShow', () => {
        doubleBackExit.reset({ dismissToast: true });
      });

      const keyboardHideSub = Keyboard.addListener('keyboardDidHide', () => {
        doubleBackExit.reset({ dismissToast: true });
      });

      const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
        const blocked =
          isBlockedRef.current ||
          Boolean(appDialog.getActive()) ||
          Boolean(Keyboard.isVisible?.());
        return doubleBackExit.handleBackPress({
          isBlocked: blocked,
          onExit: () => BackHandler.exitApp(),
        });
      });

      return () => {
        backSub.remove();
        keyboardShowSub.remove();
        keyboardHideSub.remove();
        appStateSub.remove();
        doubleBackExit.reset({ dismissToast: true });
      };
    }, [enabled]),
  );
}
