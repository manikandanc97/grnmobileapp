import React, { useEffect, useRef } from 'react';
import { Stack, useRouter, usePathname, useGlobalSearchParams } from 'expo-router';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/providers/AuthProvider';
import { StartupScreen } from '@/components/brand/StartupScreen';
import { MandatoryApkUpdateModal } from '@/components/account/MandatoryApkUpdateModal';
import { recordRouteVisit, clearNavigationHistory } from '@/lib/navigationHistory';
import { resetExitAttempt } from '@/lib/doubleBackExit';

export const unstable_settings = {
  anchor: '(tabs)',
};

function RouteVisitTracker({ active }: { active: boolean }) {
  const pathname = usePathname();
  const searchParams = useGlobalSearchParams();

  useEffect(() => {
    resetExitAttempt({ dismissToast: true });
    if (active && pathname) {
      recordRouteVisit(pathname, searchParams as Record<string, unknown>);
    }
  }, [active, pathname, searchParams]);

  return null;
}

export default function AppLayout() {
  const theme = useTheme();
  const { session, loading } = useAuth();
  const router = useRouter();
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

  if (loading || !session) return <StartupScreen />;

  return (
    <>
      <RouteVisitTracker active={Boolean(session)} />
      <MandatoryApkUpdateModal />
      <Stack
        key={session.user.id}
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.background },
        }}
      >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />

      <Stack.Screen name="sites/[id]" options={{ presentation: 'card' }} />
      <Stack.Screen name="sites/site-payment" options={{ presentation: 'modal' }} />

      <Stack.Screen name="materials" options={{ headerShown: false }} />
      <Stack.Screen name="labor" options={{ headerShown: false }} />
      <Stack.Screen name="expenses" options={{ headerShown: false }} />

      <Stack.Screen name="reports/preview" options={{ presentation: 'card' }} />

      <Stack.Screen name="more/notifications" options={{ presentation: 'card', gestureEnabled: false }} />
      <Stack.Screen name="more/app-guide" options={{ presentation: 'card' }} />
      </Stack>
    </>
  );
}
