import { Radius, Colors } from '@/constants/theme';

import React, { useMemo, useEffect } from 'react';
import { Tabs, useRouter, usePathname, useSegments } from 'expo-router';
import { recordRouteVisit, clearNavigationHistory } from '@/lib/navigationHistory';
import { View, Text, StyleSheet, Platform } from 'react-native';
import {
  Home,
  Building2,
  BarChart3,
  Settings,
  LucideIcon,
} from 'lucide-react-native';
import { useAuth } from '@/providers/AuthProvider';
import { useAppLock } from '@/providers/AppLockProvider';
import { DrawerProvider } from '@/providers/DrawerProvider';
import { StartupScreen } from '@/components/brand/StartupScreen';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

function TabIcon({ focused, IconComponent }: { focused: boolean; IconComponent: LucideIcon }) {
  return (
    <View style={styles.iconContainer}>
      <View style={[styles.activeIndicator, focused && styles.activeIndicatorVisible]} />
      <IconComponent
        size={21}
        color={focused ? Colors.light.brand : Colors.light.textSecondary}
        strokeWidth={focused ? 2.4 : 1.8}
      />
    </View>
  );
}

export default function AppLayout() {
  const { session, loading } = useAuth();
  const { securityState } = useAppLock();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const pathname = usePathname();
  const segments = useSegments();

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
            shadowColor: Colors.light.text,
            shadowOffset: { width: 0, height: -4 },
            shadowOpacity: 0.04,
            shadowRadius: 12,
            elevation: 4,
          },
    [isFormScreen, bottomInset],
  );

  React.useEffect(() => {
    if (!loading && !session) {
      clearNavigationHistory();
      router.replace('/(auth)');
    }
  }, [session, loading, router]);

  useEffect(() => {
    if (session && pathname) {
      recordRouteVisit(pathname);
    }
  }, [session, pathname]);

  if (loading || !session || securityState !== 'UNLOCKED') return <StartupScreen />;

  return (
    <DrawerProvider>
      <Tabs
        backBehavior="history"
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
          options={{
            title: 'Home',
            tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={Home} />,
          }}
        />
        <Tabs.Screen
          name="sites"
          options={{
            title: 'Sites',
            tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={Building2} />,
          }}
        />
        <Tabs.Screen
          name="reports"
          options={{
            title: 'Reports',
            tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={BarChart3} />,
          }}
        />
        <Tabs.Screen
          name="settings"
          options={{
            title: 'Settings',
            tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={Settings} />,
          }}
        />
        <Tabs.Screen name="materials" options={{ href: null, popToTopOnBlur: true }} />
        <Tabs.Screen name="labor" options={{ href: null, popToTopOnBlur: true }} />
        <Tabs.Screen name="expenses" options={{ href: null, popToTopOnBlur: true }} />
        <Tabs.Screen name="cash-book" options={{ href: null, popToTopOnBlur: true }} />
        <Tabs.Screen name="search" options={{ href: null }} />
        <Tabs.Screen name="more" options={{ href: null, popToTopOnBlur: true }} />
      </Tabs>
    </DrawerProvider>
  );
}

const styles = StyleSheet.create({
  iconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 2,
  },
  activeIndicator: {
    width: 24,
    height: 3,
    borderRadius: Radius.full,
    backgroundColor: 'transparent',
    marginBottom: 4,
  },
  activeIndicatorVisible: {
    backgroundColor: Colors.light.brand,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    marginTop: 2,
    letterSpacing: 0.1,
  },
  tabLabelActive: {
    fontWeight: '700',
    color: Colors.light.brand,
  },
});
