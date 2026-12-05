import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus, StyleSheet, View, Text } from 'react-native';
import { useAuth } from './AuthProvider';
import {
  AppLockSettings,
  AppLockSettingsError,
  appLockService,
} from '@/services/appLock';
import {
  AppLockMachineState,
  DEFAULT_APP_LOCK_SETTINGS,
  SecurityState,
  createInitialAppLockMachineState,
  reduceAppLockState,
  requiresAuthForSettingChange,
  shouldLockOnForeground,
} from '@/services/appLockStateMachine';
import { Colors, Spacing, Typography } from '@/constants/theme';
import { BrandMark } from '@/components/brand/BrandMark';
import { StartupScreen } from '@/components/brand/StartupScreen';
import { Button } from '@/components/ui/Button';

export type { AppLockSettings, SecurityState };
export { shouldLockOnForeground };

export interface SettingsUpdateResult {
  success: boolean;
  cancelled?: boolean;
  unavailable?: boolean;
  error?: string;
}

type AppLockContextType = {
  securityState: SecurityState;
  isLocked: boolean;
  isHydrated: boolean;
  isUpdatingSettings: boolean;
  settings: AppLockSettings;
  authError: string | null;
  recoveryReason: string | null;
  updateSettings: (settings: Partial<AppLockSettings>) => Promise<SettingsUpdateResult>;
  requestUnlock: () => Promise<boolean>;
  retryHydration: () => void;
};

const AppLockContext = createContext<AppLockContextType>({
  securityState: 'INITIALIZING',
  isLocked: false,
  isHydrated: false,
  isUpdatingSettings: false,
  settings: { ...DEFAULT_APP_LOCK_SETTINGS },
  authError: null,
  recoveryReason: null,
  updateSettings: async () => ({ success: false, error: 'AppLockProvider not mounted' }),
  requestUnlock: async () => false,
  retryHydration: () => {},
});

export const useAppLock = () => useContext(AppLockContext);

export const AppLockProvider = ({ children }: { children: React.ReactNode }) => {
  const { session, loading: authLoading, signOut } = useAuth();
  const sessionUserId = session?.user?.id ?? null;

  const [machineState, dispatch] = useReducer(
    reduceAppLockState,
    undefined,
    createInitialAppLockMachineState,
  );
  const [isUpdatingSettings, setIsUpdatingSettings] = useState(false);
  const [retryCounter, setRetryCounter] = useState(0);

  const machineStateRef = useRef<AppLockMachineState>(machineState);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const isAuthenticatingRef = useRef(false);
  const isUpdatingSettingsRef = useRef(false);
  const activeUserIdRef = useRef<string | null>(sessionUserId);

  useEffect(() => {
    machineStateRef.current = machineState;
    activeUserIdRef.current = sessionUserId;
  }, [machineState, sessionUserId]);

  const hydrationSeqRef = useRef(0);
  const authGenerationRef = useRef(0);
  const hydratedForUserRef = useRef<string | null>(null);
  const lastRetryCounterRef = useRef(0);

  // Coordinate auth initialization and account-specific App Lock settings hydration
  useEffect(() => {
    if (authLoading) {
      dispatch({ type: 'AUTH_LOADING' });
      return;
    }

    if (!sessionUserId) {
      hydrationSeqRef.current += 1;
      authGenerationRef.current += 1;
      hydratedForUserRef.current = null;
      isAuthenticatingRef.current = false;
      isUpdatingSettingsRef.current = false;
      dispatch({ type: 'AUTH_RESOLVED', userId: null });
      return;
    }

    const needsHydration =
      hydratedForUserRef.current !== sessionUserId ||
      lastRetryCounterRef.current !== retryCounter;

    if (!needsHydration) {
      return;
    }

    hydrationSeqRef.current += 1;
    authGenerationRef.current += 1;
    const seq = hydrationSeqRef.current;
    const targetUserId = sessionUserId;
    hydratedForUserRef.current = targetUserId;
    lastRetryCounterRef.current = retryCounter;
    isAuthenticatingRef.current = false;
    isUpdatingSettingsRef.current = false;

    dispatch({ type: 'AUTH_RESOLVED', userId: targetUserId });
    dispatch({ type: 'SETTINGS_LOADING', userId: targetUserId });

    appLockService
      .loadAccountSettings(targetUserId)
      .then((loaded) => {
        if (hydrationSeqRef.current !== seq || activeUserIdRef.current !== targetUserId) {
          return;
        }
        dispatch({ type: 'SETTINGS_LOADED', userId: targetUserId, settings: loaded });
      })
      .catch((err: unknown) => {
        if (hydrationSeqRef.current !== seq || activeUserIdRef.current !== targetUserId) {
          return;
        }
        const status =
          err instanceof AppLockSettingsError && err.code === 'CORRUPTED'
            ? 'corrupted'
            : 'error';
        const reason =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to load App Lock security settings.';
        dispatch({ type: 'SETTINGS_FAILED', userId: targetUserId, status, reason });
      });
  }, [authLoading, sessionUserId, retryCounter]);

  const retryHydration = useCallback(() => {
    setRetryCounter((c) => c + 1);
  }, []);

  const authenticateWithGuard = useCallback(
    async (allowBiometric: boolean) => {
      const targetUserId = activeUserIdRef.current;
      if (!targetUserId) {
        return { success: false, error: 'No active session' };
      }
      if (isAuthenticatingRef.current) {
        return { success: false, error: 'Authentication already in progress' };
      }

      const requestGen = authGenerationRef.current;
      isAuthenticatingRef.current = true;
      dispatch({ type: 'UNLOCK_STARTED', userId: targetUserId });

      try {
        const result = await appLockService.authenticate({ allowBiometric });
        // Ignore stale callback after logout or account switch
        if (
          requestGen !== authGenerationRef.current ||
          activeUserIdRef.current !== targetUserId
        ) {
          return { success: false, cancelled: true, error: 'Session changed during authentication.' };
        }
        if (!result.success) {
          dispatch({
            type: 'UNLOCK_FAILED',
            userId: targetUserId,
            error: result.error || 'Authentication failed',
          });
        }
        return result;
      } finally {
        isAuthenticatingRef.current = false;
      }
    },
    [],
  );

  const markUnlocked = useCallback(() => {
    const targetUserId = activeUserIdRef.current;
    if (!targetUserId) return;
    dispatch({ type: 'UNLOCK_SUCCEEDED', userId: targetUserId, now: Date.now() });
  }, []);

  const requestUnlock = useCallback(async () => {
    const current = machineStateRef.current;
    if (current.securityState !== 'LOCKED') {
      return current.securityState === 'UNLOCKED';
    }
    const result = await authenticateWithGuard(current.settings.biometric);
    if (result.success) {
      markUnlocked();
      return true;
    }
    return false;
  }, [authenticateWithGuard, markUnlocked]);

  const updateSettings = useCallback(
    async (newSettings: Partial<AppLockSettings>): Promise<SettingsUpdateResult> => {
      const targetUserId = activeUserIdRef.current;
      const current = machineStateRef.current;

      if (!targetUserId || current.securityState !== 'UNLOCKED') {
        return {
          success: false,
          error: 'Unlock the app before changing security settings.',
        };
      }

      if (isUpdatingSettingsRef.current) {
        return {
          success: false,
          error: 'A security setting update is already in progress.',
        };
      }

      const nextSettings: AppLockSettings = {
        ...current.settings,
        ...newSettings,
      };

      const needsAuth = requiresAuthForSettingChange(current.settings, newSettings);
      const requestGen = authGenerationRef.current;

      isUpdatingSettingsRef.current = true;
      setIsUpdatingSettings(true);

      try {
        if (needsAuth) {
          if (isAuthenticatingRef.current) {
            return {
              success: false,
              error: 'Authentication already in progress.',
            };
          }

          isAuthenticatingRef.current = true;
          let authResult;
          try {
            const promptMessage =
              newSettings.enabled === false
                ? 'Authenticate to disable App Lock'
                : newSettings.enabled === true
                  ? 'Authenticate to enable App Lock'
                  : newSettings.biometric === false
                    ? 'Authenticate to disable biometric unlock'
                    : 'Authenticate to change App Lock timeout';

            authResult = await appLockService.authenticate({
              allowBiometric: current.settings.biometric,
              promptMessage,
            });
          } finally {
            isAuthenticatingRef.current = false;
          }

          // Ignore stale result after logout or account switch
          if (
            requestGen !== authGenerationRef.current ||
            activeUserIdRef.current !== targetUserId
          ) {
            return {
              success: false,
              error: 'Account changed during authentication. Original settings preserved.',
            };
          }

          if (!authResult.success) {
            return {
              success: false,
              cancelled: authResult.cancelled,
              unavailable: authResult.unavailable,
              error:
                authResult.error ||
                'Authentication is required to modify security settings.',
            };
          }
        }

        // Persist before updating in-memory state (never optimistically weaken security)
        await appLockService.saveAccountSettings(targetUserId, nextSettings);

        if (
          requestGen !== authGenerationRef.current ||
          activeUserIdRef.current !== targetUserId
        ) {
          return {
            success: false,
            error: 'Account changed while saving settings.',
          };
        }

        dispatch({
          type: 'SETTINGS_UPDATED',
          userId: targetUserId,
          settings: nextSettings,
          now: Date.now(),
        });

        return { success: true };
      } catch (err: unknown) {
        return {
          success: false,
          error:
            err instanceof Error && err.message
              ? err.message
              : 'Failed to save security settings. Original settings preserved.',
        };
      } finally {
        isUpdatingSettingsRef.current = false;
        setIsUpdatingSettings(false);
      }
    },
    [],
  );

  // Monitor AppState transitions for background/foreground auto-lock
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      const prevAppState = appStateRef.current;
      appStateRef.current = nextAppState;
      dispatch({
        type: 'APP_STATE_CHANGED',
        prevAppState,
        nextAppState,
        now: Date.now(),
      });
    });

    return () => {
      subscription.remove();
    };
  }, []);

  const handleSignOutFallback = useCallback(async () => {
    hydrationSeqRef.current += 1;
    authGenerationRef.current += 1;
    isAuthenticatingRef.current = false;
    isUpdatingSettingsRef.current = false;
    setIsUpdatingSettings(false);
    await signOut();
  }, [signOut]);

  // Synchronously fail-closed during render if auth is loading or user changed before effect runs
  const effectiveSecurityState: SecurityState = authLoading
    ? 'INITIALIZING'
    : sessionUserId === null
      ? 'SIGNED_OUT'
      : machineState.activeUserId !== sessionUserId
        ? 'INITIALIZING'
        : machineState.securityState;

  const isLocked =
    effectiveSecurityState === 'LOCKED' || effectiveSecurityState === 'AUTHENTICATING';
  const isHydrated = effectiveSecurityState !== 'INITIALIZING';

  const contextValue = useMemo(
    () => ({
      securityState: effectiveSecurityState,
      isLocked,
      isHydrated,
      isUpdatingSettings,
      settings: machineState.settings,
      authError: machineState.authError,
      recoveryReason: machineState.recoveryReason,
      updateSettings,
      requestUnlock,
      retryHydration,
    }),
    [
      effectiveSecurityState,
      isLocked,
      isHydrated,
      isUpdatingSettings,
      machineState.settings,
      machineState.authError,
      machineState.recoveryReason,
      updateSettings,
      requestUnlock,
      retryHydration,
    ],
  );

  if (effectiveSecurityState === 'INITIALIZING') {
    return (
      <AppLockContext.Provider value={contextValue}>
        <StartupScreen />
      </AppLockContext.Provider>
    );
  }

  if (effectiveSecurityState === 'RECOVERY_REQUIRED') {
    return (
      <AppLockContext.Provider value={contextValue}>
        <RecoveryScreen
          reason={machineState.recoveryReason}
          onRetry={retryHydration}
          onSignOut={handleSignOutFallback}
        />
      </AppLockContext.Provider>
    );
  }

  return (
    <AppLockContext.Provider value={contextValue}>
      {isLocked ? (
        <LockScreen
          biometricEnabled={machineState.settings.biometric}
          externalError={machineState.authError}
          onAuthenticate={authenticateWithGuard}
          onUnlock={markUnlocked}
          onSignOut={handleSignOutFallback}
        />
      ) : (
        children
      )}
    </AppLockContext.Provider>
  );
};

const LockScreen = ({
  biometricEnabled,
  externalError,
  onAuthenticate,
  onUnlock,
  onSignOut,
}: {
  biometricEnabled: boolean;
  externalError: string | null;
  onAuthenticate: (allowBiometric: boolean) => Promise<{ success: boolean; error?: string }>;
  onUnlock: () => void;
  onSignOut: () => Promise<void>;
}) => {
  const [errorMsg, setErrorMsg] = useState('');
  const [isPrompting, setIsPrompting] = useState(false);
  const promptedOnMountRef = useRef(false);

  const handleUnlock = useCallback(async () => {
    setErrorMsg('');
    setIsPrompting(true);
    try {
      // Never auto-unlock when biometricEnabled is false; require OS device credential or sign-out re-auth
      if (!biometricEnabled) {
        const result = await onAuthenticate(false);
        if (result.success) {
          onUnlock();
        } else {
          setErrorMsg(result.error || 'Device authentication failed');
        }
        return;
      }
      const result = await onAuthenticate(true);
      if (result.success) {
        onUnlock();
      } else {
        setErrorMsg(result.error || 'Authentication failed');
      }
    } finally {
      setIsPrompting(false);
    }
  }, [biometricEnabled, onAuthenticate, onUnlock]);

  useEffect(() => {
    if (promptedOnMountRef.current) return;
    promptedOnMountRef.current = true;
    void handleUnlock();
  }, [handleUnlock]);

  const displayedError = errorMsg || externalError || '';

  return (
    <View style={styles.lockContainer} accessibilityRole="none">
      <View style={styles.icon}>
        <BrandMark size={72} showName={false} />
      </View>
      <Text style={styles.title} accessibilityRole="header">
        GRN
      </Text>
      <Text style={styles.subtitle}>App Locked</Text>
      <Text style={styles.prompt}>
        {biometricEnabled ? 'Unlock to manage your sites' : 'Enter device passcode to unlock'}
      </Text>

      {displayedError ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {displayedError}
        </Text>
      ) : null}

      <Button
        title={isPrompting ? 'Authenticating...' : 'Try Again'}
        onPress={handleUnlock}
        disabled={isPrompting}
        style={styles.button}
        accessibilityLabel="Try authentication again"
      />
      <Button
        title="Sign Out & Re-authenticate"
        variant="outline"
        onPress={() => void onSignOut()}
        style={styles.secondaryButton}
        accessibilityLabel="Sign out and re-authenticate"
      />
    </View>
  );
};

const RecoveryScreen = ({
  reason,
  onRetry,
  onSignOut,
}: {
  reason: string | null;
  onRetry: () => void;
  onSignOut: () => Promise<void>;
}) => {
  return (
    <View style={styles.lockContainer} accessibilityRole="none">
      <View style={styles.icon}>
        <BrandMark size={72} showName={false} />
      </View>
      <Text style={styles.title} accessibilityRole="header">
        GRN
      </Text>
      <Text style={styles.subtitle}>Security Check Required</Text>
      <Text style={styles.prompt}>
        {reason || 'App Lock settings could not be verified. Retry or sign out to continue.'}
      </Text>

      <Button
        title="Retry"
        onPress={onRetry}
        style={styles.button}
        accessibilityLabel="Retry loading security settings"
      />
      <Button
        title="Sign Out"
        variant="outline"
        onPress={() => void onSignOut()}
        style={styles.secondaryButton}
        accessibilityLabel="Sign out"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  lockContainer: {
    ...(StyleSheet.absoluteFill as any),
    backgroundColor: Colors.light.surface,
    zIndex: 9999,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  icon: {
    marginBottom: Spacing.xl,
  },
  title: {
    ...Typography.pageTitle,
    color: Colors.light.text,
    marginBottom: Spacing.xs,
  },
  subtitle: {
    ...Typography.sectionTitle,
    color: Colors.light.textSecondary,
    marginBottom: Spacing['2xl'],
  },
  prompt: {
    ...Typography.body,
    color: Colors.light.text,
    marginBottom: Spacing.xl,
    textAlign: 'center',
  },
  error: {
    ...Typography.caption,
    color: Colors.light.error,
    marginBottom: Spacing.xl,
    textAlign: 'center',
  },
  button: {
    width: '100%',
    maxWidth: 300,
  },
  secondaryButton: {
    width: '100%',
    maxWidth: 300,
    marginTop: Spacing.md,
  },
});
