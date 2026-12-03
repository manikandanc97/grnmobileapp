import { Radius, Colors } from '@/constants/theme';

import React, { useMemo, useEffect } from 'react';
import { Tabs, useRouter, usePathname, useSegments } from 'expo-router';
import { recordRouteVisit } from '@/lib/navigationHistory';
import { View, StyleSheet, Platform } from 'react-native';
import {
  Home,
  Building2,
  BarChart3,
  Settings,
  LucideIcon,
} from 'lucide-react-native';
import { useAuth } from '@/providers/AuthProvider';
import { DrawerProvider } from '@/providers/DrawerProvider';
import { StartupScreen } from '@/components/brand/StartupScreen';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

function TabIcon({ focused, IconComponent }: { focused: boolean; IconComponent: LucideIcon }) {
  return (
    <View style={[styles.iconContainer, focused && styles.iconContainerActive]}>
      <IconComponent
        size={22}
        color={focused ? Colors.light.brand : Colors.light.textSecondary}
        strokeWidth={focused ? 2.5 : 2}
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
            borderTopColor: Colors.light.border,
            borderTopWidth: 1,
            height: 62 + bottomInset,
            paddingBottom: bottomInset,
            paddingTop: 10,
            shadowColor: Colors.light.brand,
            shadowOffset: { width: 0, height: -4 },
            shadowOpacity: 0.02,
            shadowRadius: 12,
            elevation: 1,
          },
    [isFormScreen, bottomInset],
  );

  React.useEffect(() => {
    if (!loading && !session) {
      router.replace('/(auth)');
    }
  }, [session, loading, router]);

  useEffect(() => {
    if (session && pathname) {
      recordRouteVisit(pathname);
    }
  }, [session, pathname]);

  if (loading || !session) return <StartupScreen />;

  return (
    <DrawerProvider>
      <Tabs
        backBehavior="history"
        screenOptions={{
          headerShown: false,
          tabBarHideOnKeyboard: true,
          tabBarActiveTintColor: Colors.light.brand,
          tabBarInactiveTintColor: Colors.light.textMuted,
          tabBarStyle,
          tabBarLabelStyle: {
            fontSize: 12,
            fontWeight: '600',
            marginTop: 2,
            letterSpacing: 0.2,
          },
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
        <Tabs.Screen name="materials" options={{ href: null }} />
        <Tabs.Screen name="labor" options={{ href: null }} />
        <Tabs.Screen name="expenses" options={{ href: null }} />
        <Tabs.Screen name="cash-book" options={{ href: null }} />
        <Tabs.Screen name="search" options={{ href: null }} />
        <Tabs.Screen name="more" options={{ href: null }} />
      </Tabs>
    </DrawerProvider>
  );
}

const styles = StyleSheet.create({
  iconContainer: {
    paddingHorizontal: 16,
    paddingVertical: 5,
    borderRadius: Radius.lg,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconContainerActive: {
    backgroundColor: Colors.light.brandBg,
  },
});
