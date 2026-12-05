import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, useRef } from 'react';
import { AppState, AppStateStatus, StyleSheet, View, Text } from 'react-native';
import { useAuth } from './AuthProvider';
import { appLockService, AutoLockTimeout, getTimeoutMs } from '@/services/appLock';
import { Colors, Spacing, Typography } from '@/constants/theme';
import { BrandMark } from '@/components/brand/BrandMark';
import { StartupScreen } from '@/components/brand/StartupScreen';
import { Button } from '@/components/ui/Button';

export type AppLockSettings = {
  enabled: boolean;
  biometric: boolean;
  timeout: AutoLockTimeout;
};

type AppLockContextType = {
  isLocked: boolean;
  isHydrated: boolean;
  settings: AppLockSettings;
  updateSettings: (settings: Partial<AppLockSettings>) => Promise<void>;
  requestUnlock: () => Promise<boolean>;
};

const AppLockContext = createContext<AppLockContextType>({
  isLocked: false,
  isHydrated: false,
  settings: { enabled: false, biometric: true, timeout: 'Immediately' },
  updateSettings: async () => {},
  requestUnlock: async () => false,
});

export const useAppLock = () => useContext(AppLockContext);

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

export const AppLockProvider = ({ children }: { children: React.ReactNode }) => {
  const { session, signOut } = useAuth();
  const [isHydrated, setIsHydrated] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [settings, setSettings] = useState<AppLockSettings>({
    enabled: false,
    biometric: true,
    timeout: 'Immediately',
  });
  const backgroundTimeRef = useRef<number | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const isAuthenticatingRef = useRef(false);
  const lastUnlockedAtRef = useRef<number>(0);
  const prevUserIdRef = useRef<string | null>(null);
  const initialColdCheckDoneRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    appLockService.getSettings().then((loaded) => {
      if (!mounted) return;
      setSettings(loaded);
      if (loaded.enabled && session) {
        setIsLocked(true);
      }
      initialColdCheckDoneRef.current = true;
      setIsHydrated(true);
    }).catch(() => {
      if (!mounted) return;
      initialColdCheckDoneRef.current = true;
      setIsHydrated(true);
    });
    return () => {
      mounted = false;
    };
    // Hydrate once on cold startup; session transitions are handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateSettings = useCallback(async (newSettings: Partial<AppLockSettings>) => {
    if (newSettings.enabled !== undefined) {
      await appLockService.setEnabled(newSettings.enabled);
    }
    if (newSettings.biometric !== undefined) {
      await appLockService.setBiometric(newSettings.biometric);
    }
    if (newSettings.timeout !== undefined) {
      await appLockService.setTimeout(newSettings.timeout);
    }
    setSettings((prev) => ({ ...prev, ...newSettings }));
  }, []);

  const authenticateWithGuard = useCallback(async (allowBiometric: boolean) => {
    if (isAuthenticatingRef.current) {
      return { success: false, error: 'Authentication already in progress' };
    }
    isAuthenticatingRef.current = true;
    try {
      const result = await appLockService.authenticate({ allowBiometric });
      return result;
    } finally {
      isAuthenticatingRef.current = false;
    }
  }, []);

  const markUnlocked = useCallback(() => {
    lastUnlockedAtRef.current = Date.now();
    backgroundTimeRef.current = null;
    setIsLocked(false);
  }, []);

  const requestUnlock = useCallback(async () => {
    const result = await authenticateWithGuard(settings.biometric);
    if (result.success) {
      markUnlocked();
      return true;
    }
    return false;
  }, [authenticateWithGuard, markUnlocked, settings.biometric]);

  useEffect(() => {
    const nextUserId = session?.user?.id ?? null;
    const prevUserId = prevUserIdRef.current;

    if (!nextUserId) {
      backgroundTimeRef.current = null;
      isAuthenticatingRef.current = false;
      const timer = setTimeout(() => setIsLocked(false), 0);
      prevUserIdRef.current = nextUserId;
      return () => clearTimeout(timer);
    }
    if (isHydrated && settings.enabled) {
      // Lock on cold-start session hydration or account switch
      if (!initialColdCheckDoneRef.current || (prevUserId && prevUserId !== nextUserId)) {
        backgroundTimeRef.current = null;
        const timer = setTimeout(() => setIsLocked(true), 0);
        prevUserIdRef.current = nextUserId;
        return () => clearTimeout(timer);
      }
    }

    prevUserIdRef.current = nextUserId;
  }, [session, isHydrated, settings.enabled]);

  useEffect(() => {
    if (!session || !settings.enabled || !isHydrated) {
      return;
    }

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      const now = Date.now();
      if (
        shouldLockOnForeground({
          prevAppState: appStateRef.current,
          nextAppState,
          backgroundedAt: backgroundTimeRef.current,
          now,
          timeout: settings.timeout,
          isAuthenticating: isAuthenticatingRef.current,
          isCurrentlyLocked: isLocked,
          lastUnlockedAt: lastUnlockedAtRef.current,
        })
      ) {
        backgroundTimeRef.current = null;
        setIsLocked(true);
      } else if (nextAppState === 'active') {
        backgroundTimeRef.current = null;
      } else if (
        nextAppState.match(/inactive|background/) &&
        !isAuthenticatingRef.current &&
        backgroundTimeRef.current === null
      ) {
        backgroundTimeRef.current = now;
      }
      appStateRef.current = nextAppState;
    });

    return () => {
      subscription.remove();
    };
  }, [session, settings.enabled, settings.timeout, isHydrated, isLocked]);

  const handleSignOutFallback = useCallback(async () => {
    backgroundTimeRef.current = null;
    isAuthenticatingRef.current = false;
    setIsLocked(false);
    await signOut();
  }, [signOut]);

  const effectiveIsLocked = Boolean(session && settings.enabled && isLocked);

  const contextValue = useMemo(
    () => ({ isLocked: effectiveIsLocked, isHydrated, settings, updateSettings, requestUnlock }),
    [effectiveIsLocked, isHydrated, settings, updateSettings, requestUnlock]
  );

  // Prevent protected screens from rendering or flashing before lock settings are hydrated
  if (session && !isHydrated) {
    return (
      <AppLockContext.Provider value={contextValue}>
        <StartupScreen />
      </AppLockContext.Provider>
    );
  }

  return (
    <AppLockContext.Provider value={contextValue}>
      {effectiveIsLocked ? (
        <LockScreen
          biometricEnabled={settings.biometric}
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
  onAuthenticate,
  onUnlock,
  onSignOut,
}: {
  biometricEnabled: boolean;
  onAuthenticate: (allowBiometric: boolean) => Promise<{ success: boolean; error?: string }>;
  onUnlock: () => void;
  onSignOut: () => Promise<void>;
}) => {
  const [errorMsg, setErrorMsg] = useState('');
  const [isPrompting, setIsPrompting] = useState(false);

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
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void handleUnlock();
    // Prompt once on initial lock presentation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.lockContainer} accessibilityRole="none">
      <View style={styles.icon}><BrandMark size={72} showName={false} /></View>
      <Text style={styles.title} accessibilityRole="header">GRN</Text>
      <Text style={styles.subtitle}>App Locked</Text>
      <Text style={styles.prompt}>
        {biometricEnabled ? 'Unlock to manage your sites' : 'Enter device passcode to unlock'}
      </Text>

      {errorMsg ? <Text style={styles.error} accessibilityLiveRegion="polite">{errorMsg}</Text> : null}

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

const styles = StyleSheet.create({
  lockContainer: {
    ...StyleSheet.absoluteFill as any,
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
