import { Radius, Colors } from '@/constants/theme';

import React, { useMemo, useEffect, useRef } from 'react';
import { Tabs, useRouter, usePathname, useSegments, useGlobalSearchParams } from 'expo-router';
import {
  recordRouteVisit,
  clearNavigationHistory,
  resetToHomeRoot,
  handleSitesTabPress,
  handleReportsTabPress,
  handleMoreTabPress,
  type TabNavigationLike,
} from '@/lib/navigationHistory';
import { resetExitAttempt } from '@/lib/doubleBackExit';
import { View, Text, StyleSheet, Platform } from 'react-native';
import {
  Home,
  Building2,
  BarChart3,
  LayoutGrid,
  LucideIcon,
} from 'lucide-react-native';
import { useAuth } from '@/providers/AuthProvider';
import { AccountSheetProvider } from '@/providers/AccountSheetProvider';
import { StartupScreen } from '@/components/brand/StartupScreen';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

function TabIcon({ focused, IconComponent }: { focused: boolean; IconComponent: LucideIcon }) {
  return (
    <View style={[styles.iconPill, focused && styles.iconPillActive]}>
      <IconComponent
        size={24}
        color={focused ? Colors.light.brand : Colors.light.textSecondary}
        strokeWidth={2}
      />
    </View>
  );
}

export default function AppLayout() {
  const { session, loading } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const pathname = usePathname();
  const segments = useSegments();
  const searchParams = useGlobalSearchParams();
  const currentUserId = session?.user?.id ?? null;
  const prevUserIdRef = useRef<string | null>(currentUserId);

  const isFormScreen =
    segments[segments.length - 1] === 'add' ||
    segments[segments.length - 1] === 'edit' ||
    pathname.endsWith('/add') ||
    pathname.endsWith('/edit') ||
    pathname.includes('/add') ||
    pathname.includes('/edit');

  const bottomInset = Math.max(insets.bottom, Platform.OS === 'ios' ? 16 : 8);

  const tabBarStyle = useMemo(
    () =>
      isFormScreen
        ? { display: 'none' as const }
        : {
            backgroundColor: Colors.light.surface,
            borderTopColor: Colors.light.borderSubtle,
            borderTopWidth: 1,
            height: 64 + bottomInset,
            paddingBottom: bottomInset,
            paddingTop: 6,
            elevation: 0,
          },
    [isFormScreen, bottomInset],
  );

  React.useEffect(() => {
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
    <AccountSheetProvider key={session.user.id}>
      <Tabs
        key={session.user.id}
        backBehavior="initialRoute"
        screenOptions={{
          headerShown: false,
          tabBarHideOnKeyboard: true,
          tabBarActiveTintColor: Colors.light.brand,
          tabBarInactiveTintColor: Colors.light.textSecondary,
          tabBarStyle,
          tabBarLabel: ({ focused, children }) => (
            <Text style={[styles.tabLabel, focused && styles.tabLabelActive]} numberOfLines={1}>
              {children}
            </Text>
          ),
        }}
      >
        <Tabs.Screen
          name="index"
          listeners={{
            tabPress: () => {
              resetToHomeRoot();
              resetExitAttempt({ dismissToast: true });
            },
          }}
          options={{
            title: 'Home',
            tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={Home} />,
          }}
        />
        <Tabs.Screen
          name="sites"
          listeners={({ navigation }) => ({
            tabPress: (e) => {
              resetExitAttempt({ dismissToast: true });
              handleSitesTabPress(e, navigation as unknown as TabNavigationLike, pathname);
            },
          })}
          options={{
            title: 'Sites',
            tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={Building2} />,
          }}
        />
        <Tabs.Screen
          name="reports"
          listeners={({ navigation }) => ({
            tabPress: () => {
              resetExitAttempt({ dismissToast: true });
              handleReportsTabPress(navigation as unknown as TabNavigationLike);
            },
          })}
          options={{
            title: 'Reports',
            tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={BarChart3} />,
          }}
        />
        <Tabs.Screen
          name="more"
          listeners={({ navigation }) => ({
            tabPress: (e) => {
              resetExitAttempt({ dismissToast: true });
              handleMoreTabPress(e, navigation as unknown as TabNavigationLike, pathname);
            },
          })}
          options={{
            title: 'More',
            tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={LayoutGrid} />,
          }}
        />
        <Tabs.Screen name="settings" options={{ href: null }} />
        <Tabs.Screen name="materials" options={{ href: null }} />
        <Tabs.Screen name="labor" options={{ href: null }} />
        <Tabs.Screen name="expenses" options={{ href: null }} />
        <Tabs.Screen name="cash-book" options={{ href: null }} />
        <Tabs.Screen name="search" options={{ href: null }} />
      </Tabs>
    </AccountSheetProvider>
  );
}

const styles = StyleSheet.create({
  iconPill: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: Radius.full,
    backgroundColor: 'transparent',
  },
  iconPillActive: {
    backgroundColor: Colors.light.selectedBg,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    marginTop: 2,
    letterSpacing: 0.1,
  },
  tabLabelActive: {
    fontWeight: '600',
    color: Colors.light.brand,
  },
});
