import { AppStateStatus } from 'react-native';

export type AutoLockTimeout = 'Immediately' | '1 min' | '5 min' | '15 min';

export const VALID_AUTO_LOCK_TIMEOUTS: readonly AutoLockTimeout[] = [
  'Immediately',
  '1 min',
  '5 min',
  '15 min',
] as const;

export type AppLockSettings = {
  enabled: boolean;
  biometric: boolean;
  timeout: AutoLockTimeout;
};

export const DEFAULT_APP_LOCK_SETTINGS: AppLockSettings = {
  enabled: false,
  biometric: true,
  timeout: 'Immediately',
};

export type SecurityState =
  | 'INITIALIZING'
  | 'SIGNED_OUT'
  | 'LOCKED'
  | 'AUTHENTICATING'
  | 'UNLOCKED'
  | 'RECOVERY_REQUIRED';

export type SettingsLoadStatus =
  | 'uninitialized'
  | 'loading'
  | 'loaded'
  | 'error'
  | 'corrupted';

export interface AppLockMachineState {
  securityState: SecurityState;
  activeUserId: string | null;
  authInitialized: boolean;
  settingsUserId: string | null;
  settingsStatus: SettingsLoadStatus;
  settings: AppLockSettings;
  authError: string | null;
  recoveryReason: string | null;
  lastUnlockedAt: number;
  backgroundedAt: number | null;
}

export type AppLockMachineEvent =
  | { type: 'AUTH_LOADING' }
  | { type: 'AUTH_RESOLVED'; userId: string | null }
  | { type: 'SETTINGS_LOADING'; userId: string }
  | { type: 'SETTINGS_LOADED'; userId: string; settings: AppLockSettings }
  | { type: 'SETTINGS_FAILED'; userId: string; status: 'error' | 'corrupted'; reason: string }
  | { type: 'UNLOCK_STARTED'; userId: string }
  | { type: 'UNLOCK_SUCCEEDED'; userId: string; now: number }
  | { type: 'UNLOCK_FAILED'; userId: string; error: string }
  | { type: 'SETTINGS_UPDATED'; userId: string; settings: AppLockSettings; now?: number }
  | {
      type: 'APP_STATE_CHANGED';
      prevAppState: AppStateStatus | string;
      nextAppState: AppStateStatus | string;
      now: number;
    };

export const getTimeoutMs = (timeout: AutoLockTimeout): number => {
  switch (timeout) {
    case 'Immediately':
      return 0;
    case '1 min':
      return 60 * 1000;
    case '5 min':
      return 5 * 60 * 1000;
    case '15 min':
      return 15 * 60 * 1000;
    default:
      return 0;
  }
};

/**
 * Determines whether changing from `current` to `next` weakens or toggles
 * security protection and therefore requires local authentication first.
 */
export function requiresAuthForSettingChange(
  current: AppLockSettings,
  next: Partial<AppLockSettings>,
): boolean {
  if (next.enabled !== undefined && next.enabled !== current.enabled) {
    return true;
  }
  if (next.biometric === false && current.biometric === true) {
    return true;
  }
  if (
    next.timeout !== undefined &&
    getTimeoutMs(next.timeout) > getTimeoutMs(current.timeout)
  ) {
    return true;
  }
  return false;
}

/**
 * Pure helper evaluating whether an AppState transition should lock the app.
 */
export function shouldLockOnForeground(params: {
  prevAppState: AppStateStatus | string;
  nextAppState: AppStateStatus | string;
  backgroundedAt: number | null;
  now: number;
  timeout: AutoLockTimeout;
  isAuthenticating: boolean;
  isCurrentlyLocked: boolean;
  lastUnlockedAt: number;
}): boolean {
  const {
    prevAppState,
    nextAppState,
    backgroundedAt,
    now,
    timeout,
    isAuthenticating,
    isCurrentlyLocked,
    lastUnlockedAt,
  } = params;

  if (isAuthenticating || isCurrentlyLocked) return false;
  if (!String(prevAppState).match(/inactive|background/) || nextAppState !== 'active') {
    return false;
  }
  if (now - lastUnlockedAt < 1000) return false;
  if (backgroundedAt === null) return false;

  const elapsed = now - backgroundedAt;
  return elapsed >= getTimeoutMs(timeout);
}

export function createInitialAppLockMachineState(): AppLockMachineState {
  return {
    securityState: 'INITIALIZING',
    activeUserId: null,
    authInitialized: false,
    settingsUserId: null,
    settingsStatus: 'uninitialized',
    settings: { ...DEFAULT_APP_LOCK_SETTINGS },
    authError: null,
    recoveryReason: null,
    lastUnlockedAt: 0,
    backgroundedAt: null,
  };
}

function resolvePostHydrationState(state: AppLockMachineState): AppLockMachineState {
  if (!state.authInitialized) {
    return {
      ...state,
      securityState: 'INITIALIZING',
    };
  }

  if (!state.activeUserId) {
    return {
      ...state,
      securityState: 'SIGNED_OUT',
      settingsUserId: null,
      settingsStatus: 'uninitialized',
      settings: { ...DEFAULT_APP_LOCK_SETTINGS },
      authError: null,
      recoveryReason: null,
      lastUnlockedAt: 0,
      backgroundedAt: null,
    };
  }

  // Wait for account-specific settings for the currently active user
  if (state.settingsUserId !== state.activeUserId) {
    return {
      ...state,
      securityState: 'INITIALIZING',
    };
  }

  if (state.settingsStatus === 'error' || state.settingsStatus === 'corrupted') {
    return {
      ...state,
      securityState: 'RECOVERY_REQUIRED',
      backgroundedAt: null,
    };
  }

  if (state.settingsStatus !== 'loaded') {
    return {
      ...state,
      securityState: 'INITIALIZING',
    };
  }

  return {
    ...state,
    securityState: state.settings.enabled ? 'LOCKED' : 'UNLOCKED',
    authError: null,
    recoveryReason: null,
    backgroundedAt: null,
  };
}

/**
 * Pure deterministic reducer for App Lock security state.
 * Fails closed on uninitialized, error, or corrupted states and ignores stale
 * user events after logout or account switches.
 */
export function reduceAppLockState(
  state: AppLockMachineState,
  event: AppLockMachineEvent,
): AppLockMachineState {
  switch (event.type) {
    case 'AUTH_LOADING': {
      return {
        ...state,
        securityState: 'INITIALIZING',
        authInitialized: false,
        authError: null,
        recoveryReason: null,
        backgroundedAt: null,
      };
    }

    case 'AUTH_RESOLVED': {
      if (event.userId === null) {
        return {
          securityState: 'SIGNED_OUT',
          activeUserId: null,
          authInitialized: true,
          settingsUserId: null,
          settingsStatus: 'uninitialized',
          settings: { ...DEFAULT_APP_LOCK_SETTINGS },
          authError: null,
          recoveryReason: null,
          lastUnlockedAt: 0,
          backgroundedAt: null,
        };
      }

      const isSameUser = state.activeUserId === event.userId;
      const hasSettingsForUser =
        (state.activeUserId === null || isSameUser) && state.settingsUserId === event.userId;

      const nextState: AppLockMachineState = {
        ...state,
        activeUserId: event.userId,
        authInitialized: true,
        settingsUserId: hasSettingsForUser ? state.settingsUserId : null,
        settingsStatus: hasSettingsForUser ? state.settingsStatus : 'uninitialized',
        settings: hasSettingsForUser ? state.settings : { ...DEFAULT_APP_LOCK_SETTINGS },
        authError: null,
        recoveryReason: hasSettingsForUser ? state.recoveryReason : null,
        lastUnlockedAt: isSameUser ? state.lastUnlockedAt : 0,
        backgroundedAt: null,
      };

      // If this exact user was already unlocked or authenticating and settings are still loaded, keep it
      if (
        isSameUser &&
        hasSettingsForUser &&
        state.settingsStatus === 'loaded' &&
        (state.securityState === 'UNLOCKED' ||
          state.securityState === 'AUTHENTICATING' ||
          state.securityState === 'LOCKED')
      ) {
        return state.authInitialized ? state : { ...nextState, securityState: state.securityState };
      }

      return resolvePostHydrationState(nextState);
    }

    case 'SETTINGS_LOADING': {
      // Ignore stale loading events for a different user once auth has resolved to another user
      if (state.authInitialized && state.activeUserId !== event.userId) {
        return state;
      }
      return {
        ...state,
        securityState: 'INITIALIZING',
        settingsUserId: event.userId,
        settingsStatus: 'loading',
        recoveryReason: null,
        authError: null,
      };
    }

    case 'SETTINGS_LOADED': {
      // Ignore stale settings response if auth already resolved to a different/signed-out user
      if (state.authInitialized && state.activeUserId !== event.userId) {
        return state;
      }
      const nextState: AppLockMachineState = {
        ...state,
        settingsUserId: event.userId,
        settingsStatus: 'loaded',
        settings: { ...event.settings },
        recoveryReason: null,
      };
      return resolvePostHydrationState(nextState);
    }

    case 'SETTINGS_FAILED': {
      if (state.authInitialized && state.activeUserId !== event.userId) {
        return state;
      }
      const nextState: AppLockMachineState = {
        ...state,
        settingsUserId: event.userId,
        settingsStatus: event.status,
        settings: { ...DEFAULT_APP_LOCK_SETTINGS },
        recoveryReason: event.reason,
      };
      return resolvePostHydrationState(nextState);
    }

    case 'UNLOCK_STARTED': {
      if (state.activeUserId !== event.userId || state.securityState !== 'LOCKED') {
        return state;
      }
      return {
        ...state,
        securityState: 'AUTHENTICATING',
        authError: null,
      };
    }

    case 'UNLOCK_SUCCEEDED': {
      if (
        state.activeUserId !== event.userId ||
        (state.securityState !== 'AUTHENTICATING' && state.securityState !== 'LOCKED')
      ) {
        return state;
      }
      return {
        ...state,
        securityState: 'UNLOCKED',
        authError: null,
        lastUnlockedAt: event.now,
        backgroundedAt: null,
      };
    }

    case 'UNLOCK_FAILED': {
      if (
        state.activeUserId !== event.userId ||
        (state.securityState !== 'AUTHENTICATING' && state.securityState !== 'LOCKED')
      ) {
        return state;
      }
      return {
        ...state,
        securityState: 'LOCKED',
        authError: event.error,
      };
    }

    case 'SETTINGS_UPDATED': {
      if (state.activeUserId !== event.userId || state.securityState !== 'UNLOCKED') {
        return state;
      }
      return {
        ...state,
        settings: { ...event.settings },
        lastUnlockedAt: event.now ?? state.lastUnlockedAt,
        backgroundedAt: null,
      };
    }

    case 'APP_STATE_CHANGED': {
      if (
        !state.authInitialized ||
        !state.activeUserId ||
        !state.settings.enabled ||
        state.settingsStatus !== 'loaded'
      ) {
        return state;
      }

      const isAuthenticating = state.securityState === 'AUTHENTICATING';
      const isCurrentlyLocked =
        state.securityState === 'LOCKED' ||
        state.securityState === 'INITIALIZING' ||
        state.securityState === 'RECOVERY_REQUIRED';

      if (
        shouldLockOnForeground({
          prevAppState: event.prevAppState,
          nextAppState: event.nextAppState,
          backgroundedAt: state.backgroundedAt,
          now: event.now,
          timeout: state.settings.timeout,
          isAuthenticating,
          isCurrentlyLocked,
          lastUnlockedAt: state.lastUnlockedAt,
        })
      ) {
        return {
          ...state,
          securityState: 'LOCKED',
          backgroundedAt: null,
          authError: null,
        };
      }

      if (event.nextAppState === 'active') {
        return state.backgroundedAt === null ? state : { ...state, backgroundedAt: null };
      }

      if (
        String(event.nextAppState).match(/inactive|background/) &&
        !isAuthenticating &&
        state.securityState === 'UNLOCKED' &&
        state.backgroundedAt === null
      ) {
        return {
          ...state,
          backgroundedAt: event.now,
        };
      }

      return state;
    }

    default:
      return state;
  }
}
