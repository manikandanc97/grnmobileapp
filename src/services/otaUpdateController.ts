import { Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import * as Updates from 'expo-updates';
import { appDialog } from '@/lib/appDialog';
import { getReloadSafetyStatus } from '@/lib/updateReloadGuard';
import { offlineSync } from '@/services/offlineSync';
import { createOtaUpdateController } from '@/services/otaUpdateCore';

export type {
  OtaStatus,
  OtaUpdateControllerDeps,
  OtaUpdateState,
} from '@/services/otaUpdateCore';
export { createOtaUpdateController };

function defaultIsSupported(): { supported: boolean; reason: string | null } {
  if (__DEV__) {
    return {
      supported: false,
      reason: 'OTA updates are disabled in development mode.',
    };
  }
  if (Platform.OS === 'web') {
    return {
      supported: false,
      reason: 'OTA updates are only supported on native iOS and Android builds.',
    };
  }
  if (!Updates.isEnabled) {
    return {
      supported: false,
      reason: 'OTA updates are not enabled for this build.',
    };
  }
  return { supported: true, reason: null };
}

export const otaUpdateController = createOtaUpdateController({
  isSupported: defaultIsSupported,
  isConnected: async () => {
    const net = await NetInfo.fetch();
    return Boolean(net.isConnected) && net.isInternetReachable !== false;
  },
  checkForUpdateAsync: async () => {
    const res = await Updates.checkForUpdateAsync();
    return {
      isAvailable: res.isAvailable,
      manifest:
        res.isAvailable && 'manifest' in res && res.manifest
          ? {
              id: res.manifest.id,
              createdAt:
                'createdAt' in res.manifest && typeof res.manifest.createdAt === 'string'
                  ? res.manifest.createdAt
                  : undefined,
            }
          : null,
    };
  },
  fetchUpdateAsync: async () => {
    const res = await Updates.fetchUpdateAsync();
    return {
      isNew: res.isNew,
      manifest:
        res.isNew && 'manifest' in res && res.manifest
          ? {
              id: res.manifest.id,
              createdAt:
                'createdAt' in res.manifest && typeof res.manifest.createdAt === 'string'
                  ? res.manifest.createdAt
                  : undefined,
            }
          : null,
    };
  },
  reloadAsync: () => Updates.reloadAsync(),
  getReloadSafety: getReloadSafetyStatus,
  getDefaultSafetyContext: () => ({
    isSyncing: offlineSync.getIsSyncing(),
  }),
  showPrompt: ({ id, title, message, confirmText, cancelText = 'Later', onConfirm }) => {
    appDialog.show({
      id,
      title,
      message,
      tone: 'info',
      buttons: [
        { text: cancelText, style: 'cancel' },
        { text: confirmText, style: 'default', onPress: onConfirm },
      ],
    });
  },
  showBlockedAlert: (title, message) => {
    appDialog.show({
      id: 'ota-reload-blocked',
      title,
      message,
      tone: 'warning',
      buttons: [{ text: 'OK', style: 'default' }],
    });
  },
});
