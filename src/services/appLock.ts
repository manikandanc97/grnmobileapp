import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LocalAuthentication from 'expo-local-authentication';
import {
  AppLockSettings,
  AutoLockTimeout,
  DEFAULT_APP_LOCK_SETTINGS,
  VALID_AUTO_LOCK_TIMEOUTS,
  getTimeoutMs,
  requiresAuthForSettingChange,
} from './appLockStateMachine';

export {
  AppLockSettings,
  AutoLockTimeout,
  DEFAULT_APP_LOCK_SETTINGS,
  VALID_AUTO_LOCK_TIMEOUTS,
  getTimeoutMs,
  requiresAuthForSettingChange,
};

const APP_LOCK_SETTINGS_KEY_PREFIX = 'app_lock_settings_v2:';

export interface AppLockAuthResult {
  success: boolean;
  error?: string;
  cancelled?: boolean;
  unavailable?: boolean;
}

export interface AppLockSettingsUpdateResult {
  success: boolean;
  settings?: AppLockSettings;
  cancelled?: boolean;
  unavailable?: boolean;
  error?: string;
}

export class AppLockSettingsError extends Error {
  code: 'READ_FAILED' | 'CORRUPTED' | 'WRITE_FAILED';

  constructor(code: 'READ_FAILED' | 'CORRUPTED' | 'WRITE_FAILED', message: string) {
    super(message);
    this.name = 'AppLockSettingsError';
    this.code = code;
  }
}

export function getAccountAppLockKey(userId: string): string {
  return `${APP_LOCK_SETTINGS_KEY_PREFIX}${userId}`;
}

export function parseAppLockSettingsPayload(raw: string): AppLockSettings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppLockSettingsError(
      'CORRUPTED',
      'App Lock settings are corrupted and could not be parsed.',
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppLockSettingsError(
      'CORRUPTED',
      'App Lock settings have an invalid format.',
    );
  }

  const record = parsed as Record<string, unknown>;
  if (
    typeof record.enabled !== 'boolean' ||
    typeof record.biometric !== 'boolean' ||
    typeof record.timeout !== 'string' ||
    !VALID_AUTO_LOCK_TIMEOUTS.includes(record.timeout as AutoLockTimeout)
  ) {
    throw new AppLockSettingsError(
      'CORRUPTED',
      'App Lock settings contain invalid or tampered values.',
    );
  }

  return {
    enabled: record.enabled,
    biometric: record.biometric,
    timeout: record.timeout as AutoLockTimeout,
  };
}

export const appLockService = {
  /**
   * Loads account-specific App Lock settings.
   * Fails closed by throwing AppLockSettingsError on storage errors or corruption.
   */
  async loadAccountSettings(userId: string): Promise<AppLockSettings> {
    if (!userId) {
      throw new AppLockSettingsError('READ_FAILED', 'No active account for App Lock settings.');
    }

    let raw: string | null;
    try {
      raw = await AsyncStorage.getItem(getAccountAppLockKey(userId));
    } catch {
      throw new AppLockSettingsError(
        'READ_FAILED',
        'Unable to read App Lock settings from device storage.',
      );
    }

    if (raw === null) {
      return { ...DEFAULT_APP_LOCK_SETTINGS };
    }

    return parseAppLockSettingsPayload(raw);
  },

  /**
   * Persists account-specific App Lock settings.
   */
  async saveAccountSettings(userId: string, settings: AppLockSettings): Promise<void> {
    if (!userId) {
      throw new AppLockSettingsError('WRITE_FAILED', 'No active account for App Lock settings.');
    }

    if (
      typeof settings.enabled !== 'boolean' ||
      typeof settings.biometric !== 'boolean' ||
      !VALID_AUTO_LOCK_TIMEOUTS.includes(settings.timeout)
    ) {
      throw new AppLockSettingsError('WRITE_FAILED', 'Invalid App Lock settings.');
    }

    try {
      await AsyncStorage.setItem(getAccountAppLockKey(userId), JSON.stringify(settings));
    } catch {
      throw new AppLockSettingsError(
        'WRITE_FAILED',
        'Failed to save App Lock settings. Original settings preserved.',
      );
    }
  },

  /**
   * Resets account-specific App Lock settings (used during explicit recovery/sign-out if needed).
   */
  async clearAccountSettings(userId: string): Promise<void> {
    if (!userId) return;
    await AsyncStorage.removeItem(getAccountAppLockKey(userId));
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

  async authenticate(options?: {
    allowBiometric?: boolean;
    promptMessage?: string;
  }): Promise<AppLockAuthResult> {
    const allowBiometric = options?.allowBiometric !== false;
    try {
      const enrolledLevel = await LocalAuthentication.getEnrolledLevelAsync();
      if (enrolledLevel === LocalAuthentication.SecurityLevel.NONE) {
        return {
          success: false,
          unavailable: true,
          error:
            'No device lock screen (biometric or passcode) is configured. Sign out and re-authenticate to continue.',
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
        promptMessage:
          options?.promptMessage ||
          (allowBiometric ? 'Authenticate to continue' : 'Enter device passcode to unlock'),
        fallbackLabel: 'Use Passcode',
        cancelLabel: 'Cancel',
        disableDeviceFallback: false,
      });

      if (result.success) {
        return { success: true };
      }

      const errCode = result.error || 'Authentication failed';
      const cancelled =
        errCode === 'user_cancel' || errCode === 'system_cancel' || errCode === 'app_cancel';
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
  },
};
