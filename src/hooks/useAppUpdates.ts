import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import { appDialog } from '@/lib/appDialog';

const MIN_CHECK_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Checks for EAS OTA updates in the background on release native builds,
 * downloads them silently, and prompts the user to restart when ready.
 */
export function useAppUpdates() {
  const checkingRef = useRef(false);
  const lastCheckedAtRef = useRef(0);
  const promptedRef = useRef(false);

  useEffect(() => {
    if (__DEV__ || Platform.OS === 'web' || !Updates.isEnabled) {
      return;
    }

    let cancelled = false;

    const checkAndFetchUpdate = async (force = false) => {
      if (cancelled || checkingRef.current || promptedRef.current) {
        return;
      }
      const now = Date.now();
      if (!force && now - lastCheckedAtRef.current < MIN_CHECK_INTERVAL_MS) {
        return;
      }

      checkingRef.current = true;
      lastCheckedAtRef.current = now;
      try {
        const result = await Updates.checkForUpdateAsync();
        if (cancelled || !result.isAvailable) {
          return;
        }

        const fetched = await Updates.fetchUpdateAsync();
        if (cancelled || !fetched.isNew) {
          return;
        }

        promptedRef.current = true;
        appDialog.show({
          id: 'ota-update-available',
          title: 'Update Available',
          message:
            'A new app update has been downloaded. Restart now to apply it, or it will apply automatically on your next restart.',
          tone: 'info',
          buttons: [
            { text: 'Later', style: 'cancel' },
            {
              text: 'Restart Now',
              style: 'default',
              onPress: () => {
                void Updates.reloadAsync().catch(() => {});
              },
            },
          ],
        });
      } catch {
        // Silent fail when offline or update server is unreachable
      } finally {
        checkingRef.current = false;
      }
    };

    void checkAndFetchUpdate(true);

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void checkAndFetchUpdate(false);
      }
    });

    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);
}
