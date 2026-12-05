import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LocalAuthentication from 'expo-local-authentication';

const APP_LOCK_ENABLED_KEY = 'app_lock_enabled';
const APP_LOCK_BIOMETRIC_KEY = 'app_lock_biometric';
const APP_LOCK_TIMEOUT_KEY = 'app_lock_timeout';

export type AutoLockTimeout = 'Immediately' | '1 min' | '5 min' | '15 min';

export interface AppLockAuthResult {
  success: boolean;
  error?: string;
  cancelled?: boolean;
  unavailable?: boolean;
}

export const getTimeoutMs = (timeout: AutoLockTimeout): number => {
  switch (timeout) {
    case 'Immediately': return 0;
    case '1 min': return 60 * 1000;
    case '5 min': return 5 * 60 * 1000;
    case '15 min': return 15 * 60 * 1000;
    default: return 0;
  }
};

export const appLockService = {
  async getSettings() {
    try {
      const [enabledStr, biometricStr, timeoutStr] = await Promise.all([
        AsyncStorage.getItem(APP_LOCK_ENABLED_KEY),
        AsyncStorage.getItem(APP_LOCK_BIOMETRIC_KEY),
        AsyncStorage.getItem(APP_LOCK_TIMEOUT_KEY)
      ]);
      return {
        enabled: enabledStr === 'true',
        biometric: biometricStr !== 'false', // default to true if null
        timeout: (timeoutStr as AutoLockTimeout) || 'Immediately'
      };
    } catch {
      return { enabled: false, biometric: true, timeout: 'Immediately' as AutoLockTimeout };
    }
  },

  async setEnabled(enabled: boolean) {
    await AsyncStorage.setItem(APP_LOCK_ENABLED_KEY, enabled.toString());
  },

  async setBiometric(enabled: boolean) {
    await AsyncStorage.setItem(APP_LOCK_BIOMETRIC_KEY, enabled.toString());
  },

  async setTimeout(timeout: AutoLockTimeout) {
    await AsyncStorage.setItem(APP_LOCK_TIMEOUT_KEY, timeout);
  },

  async isBiometricAvailable() {
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      return hasHardware && isEnrolled;
    } catch {
      return false;
    }
  },

  async authenticate(options?: { allowBiometric?: boolean }): Promise<AppLockAuthResult> {
    const allowBiometric = options?.allowBiometric !== false;
    try {
      const enrolledLevel = await LocalAuthentication.getEnrolledLevelAsync();
      if (enrolledLevel === LocalAuthentication.SecurityLevel.NONE) {
        return {
          success: false,
          unavailable: true,
          error: 'No device lock screen (biometric or passcode) is configured. Sign out and re-authenticate to continue.',
        };
      }

      if (allowBiometric) {
        const isAvailable = await this.isBiometricAvailable();
        if (!isAvailable && enrolledLevel < LocalAuthentication.SecurityLevel.SECRET) {
          return {
            success: false,
            unavailable: true,
            error: 'Biometric authentication is not available or not enrolled on this device.',
          };
        }
      }

      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: allowBiometric ? 'Authenticate to continue' : 'Enter device passcode to unlock',
        fallbackLabel: 'Use Passcode',
        cancelLabel: 'Cancel',
        disableDeviceFallback: false,
      });

      if (result.success) {
        return { success: true };
      }

      const errCode = result.error || 'Authentication failed';
      const cancelled = errCode === 'user_cancel' || errCode === 'system_cancel' || errCode === 'app_cancel';
      return {
        success: false,
        cancelled,
        error: cancelled ? 'Authentication cancelled. Tap Try Again to unlock.' : errCode,
      };
    } catch {
      return {
        success: false,
        unavailable: true,
        error: 'Authentication service unavailable. Please try again or sign out.',
      };
    }
  }
};
