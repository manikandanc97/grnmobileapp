import '@/global.css';
import { DefaultTheme, ThemeProvider, Stack, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { View, Platform, StyleSheet, LogBox, Text, Pressable } from 'react-native';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Uniwind } from 'uniwind';

import { AuthProvider } from '@/providers/AuthProvider';
import { OfflineSyncProvider } from '@/providers/OfflineSyncProvider';
import { NotificationProvider } from '@/providers/NotificationProvider';
import { NotificationBanner } from '@/components/ui/NotificationBanner';
import { OfflineBanner } from '@/components/ui/OfflineBanner';
import { ToastProvider } from '@/providers/ToastProvider';
import { HelpProvider } from '@/providers/HelpProvider';
import { AppDialogHost } from '@/components/ui/AppDialogHost';
import { ButtonTokens, Colors, Typography } from '@/constants/theme';
import { useAppUpdates } from '@/hooks/useAppUpdates';

if (__DEV__) {
  LogBox.ignoreLogs([
    '"shadow*" style props are deprecated',
    'RNGoogleSignIn: you are calling a not-implemented method',
    'Animated: `useNativeDriver` is not supported',
    // Known expo-router@57.0.32 useLinking.native.js:127 dev-mode warning during ExpoRoot mount
    "Can't perform a React state update on a component that hasn't mounted yet",
  ]);
}

SplashScreen.preventAutoHideAsync();

try {
  Uniwind.setTheme('light');
} catch {
  // Ignore if Uniwind runtime is not initialized in a test environment
}

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const errorMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
      ? error
      : (error as any)?.message || JSON.stringify(error) || 'An unexpected error occurred';

  return (
    <View style={styles.errorBoundaryContainer}>
      <Text style={styles.errorBoundaryTitle}>Something went wrong</Text>
      <Text style={styles.errorBoundaryMessage}>{errorMessage}</Text>
      <Pressable onPress={retry} style={styles.errorBoundaryRetryBtn}>
        <Text style={styles.errorBoundaryRetryText}>Try Again</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  useAppUpdates();

  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <OfflineSyncProvider>
          <NotificationProvider>
            <ToastProvider>
              <HelpProvider>
                <ThemeProvider value={DefaultTheme}>
                  <View style={styles.container}>
                    <View style={styles.mobileWrapper}>
                      <OfflineBanner />
                      <NotificationBanner />
                      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.light.background } }}>
                        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
                        <Stack.Screen name="(app)" options={{ headerShown: false }} />
                      </Stack>
                    </View>
                  </View>
                  <StatusBar style="dark" />
                  <AppDialogHost />
                </ThemeProvider>
              </HelpProvider>
            </ToastProvider>
          </NotificationProvider>
        </OfflineSyncProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Platform.OS === 'web' ? Colors.light.surfaceMuted : Colors.light.surface,
  },
  mobileWrapper: {
    flex: 1,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 480 : '100%',
    marginHorizontal: 'auto',
    backgroundColor: Colors.light.surface,
    ...(Platform.OS === 'web'
      ? {
          shadowColor: Colors.light.text,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.1,
          shadowRadius: 12,
          borderLeftWidth: 1,
          borderRightWidth: 1,
          borderColor: Colors.light.borderStrong,
        }
      : {}),
  },
  errorBoundaryContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: Colors.light.background,
  },
  errorBoundaryTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.light.error,
    marginBottom: 8,
  },
  errorBoundaryMessage: {
    fontSize: 14,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  errorBoundaryRetryBtn: {
    backgroundColor: Colors.light.brand,
    minHeight: ButtonTokens.standardHeight,
    paddingHorizontal: ButtonTokens.paddingHorizontal,
    borderRadius: ButtonTokens.borderRadius,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorBoundaryRetryText: {
    ...Typography.button,
    color: Colors.light.onPrimary,
  },
});
