import { Radius, Colors } from '@/constants/theme';
import React, { useMemo } from 'react';
import { Tabs } from 'expo-router';
import { View, Text, StyleSheet, Platform } from 'react-native';
import {
  Home,
  Building2,
  BarChart3,
  Search,
  LucideIcon,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  resetToHomeRoot,
  handleSitesTabPress,
  handleReportsTabPress,
  handleSearchTabPress,
  type TabNavigationLike,
} from '@/lib/navigationHistory';
import { resetExitAttempt } from '@/lib/doubleBackExit';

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

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Platform.OS === 'ios' ? 16 : 8);

  const tabBarStyle = useMemo(
    () => ({
      backgroundColor: Colors.light.surface,
      borderTopColor: Colors.light.borderSubtle,
      borderTopWidth: 1,
      height: 64 + bottomInset,
      paddingBottom: bottomInset,
      paddingTop: 6,
      elevation: 0,
    }),
    [bottomInset],
  );

  return (
    <Tabs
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
          tabPress: () => {
            resetExitAttempt({ dismissToast: true });
            handleSitesTabPress(navigation as unknown as TabNavigationLike);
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
        name="search"
        listeners={() => ({
          tabPress: () => {
            resetExitAttempt({ dismissToast: true });
            handleSearchTabPress();
          },
        })}
        options={{
          title: 'Search',
          tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={Search} />,
        }}
      />
    </Tabs>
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
