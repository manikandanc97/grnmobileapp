import { useEffect } from 'react';
import { AppState } from 'react-native';
import { otaUpdateController } from '@/services/otaUpdateController';

/**
 * Runs background EAS OTA update checks on release native builds via the shared
 * OTA update controller, downloading compatible updates silently and prompting
 * for a safe restart when ready.
 */
export function useAppUpdates() {
  useEffect(() => {
    void otaUpdateController.checkAndFetchAuto(true);

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void otaUpdateController.checkAndFetchAuto(false);
      }
    });

    return () => {
      subscription.remove();
    };
  }, []);
}
