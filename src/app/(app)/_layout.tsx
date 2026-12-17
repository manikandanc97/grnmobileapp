import React, { useEffect, useRef } from 'react';
import { Stack, useRouter, usePathname, useGlobalSearchParams } from 'expo-router';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { AccountSheetProvider } from '@/providers/AccountSheetProvider';
import { StartupScreen } from '@/components/brand/StartupScreen';
import { recordRouteVisit, clearNavigationHistory } from '@/lib/navigationHistory';
import { resetExitAttempt } from '@/lib/doubleBackExit';

export const unstable_settings = {
  initialRouteName: '(tabs)',
};

export default function AppLayout() {
  const { session, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useGlobalSearchParams();
  const currentUserId = session?.user?.id ?? null;
  const prevUserIdRef = useRef<string | null>(currentUserId);

  useEffect(() => {
    if (prevUserIdRef.current !== currentUserId) {
      prevUserIdRef.current = currentUserId;
      clearNavigationHistory();
      resetExitAttempt({ dismissToast: true });
    }
    if (!loading && !session) {
      clearNavigationHistory();
      resetExitAttempt({ dismissToast: true });
      router.replace('/(auth)');
    }
  }, [session, currentUserId, loading, router]);

  useEffect(() => {
    resetExitAttempt({ dismissToast: true });
    if (session && pathname) {
      recordRouteVisit(pathname, searchParams as Record<string, unknown>);
    }
  }, [session, pathname, searchParams]);

  if (loading || !session) return <StartupScreen />;

  return (
    <AccountSheetProvider>
      <Stack
        key={session.user.id}
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: Colors.light.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />

        <Stack.Screen name="sites/[id]" options={{ presentation: 'card' }} />
        <Stack.Screen name="sites/add" options={{ presentation: 'modal' }} />
        <Stack.Screen name="sites/edit" options={{ presentation: 'modal' }} />
        <Stack.Screen name="sites/site-payment" options={{ presentation: 'modal' }} />

        <Stack.Screen name="materials" options={{ headerShown: false }} />
        <Stack.Screen name="labor" options={{ headerShown: false }} />
        <Stack.Screen name="expenses" options={{ headerShown: false }} />

        <Stack.Screen name="more/notifications" options={{ presentation: 'card', gestureEnabled: false }} />

        <Stack.Screen name="search" options={{ presentation: 'card' }} />
      </Stack>
    </AccountSheetProvider>
  );
}
