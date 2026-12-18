import { Radius, IconSizes, IconStrokeWidths, Spacing } from '@/constants/theme';
import React, { useMemo } from 'react';
import { Tabs } from 'expo-router';
import { View, Text, StyleSheet, Platform } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { AppIcons } from '@/constants/icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/hooks/use-theme';
import { getUserDisplayProfile } from '@/lib/accountIdentity';
import {
  resetToHomeRoot,
  handleSitesTabPress,
  handleReportsTabPress,
  handleProfileTabPress,
  type TabNavigationLike,
} from '@/lib/navigationHistory';
import { resetExitAttempt } from '@/lib/doubleBackExit';

function TabIcon({ focused, IconComponent }: { focused: boolean; IconComponent: LucideIcon }) {
  const theme = useTheme();
  return (
    <View style={[styles.iconPill, focused && { backgroundColor: theme.selectedBg }]}>
      <IconComponent
        size={IconSizes.lg}
        color={focused ? theme.brand : theme.textSecondary}
        strokeWidth={IconStrokeWidths.regular}
      />
    </View>
  );
}

function ProfileTabIcon({ focused }: { focused: boolean }) {
  const theme = useTheme();
  const { session } = useAuth();
  const { initials, avatarUrl } = getUserDisplayProfile(session?.user);

  return (
    <View
      style={[
        styles.iconPill,
        styles.avatarIconPill,
        focused && { backgroundColor: theme.selectedBg },
      ]}
    >
      <UserAvatar
        avatarUrl={avatarUrl}
        initials={initials}
        size={IconSizes.lg + Spacing.xs}
        borderColor={focused ? theme.primary : theme.borderStrong}
        initialsColor={focused ? theme.primary : theme.brand}
      />
    </View>
  );
}

export default function TabsLayout() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Platform.OS === 'ios' ? 16 : 8);

  const tabBarStyle = useMemo(
    () => ({
      backgroundColor: theme.surface,
      borderTopColor: theme.borderSubtle,
      borderTopWidth: 1,
      height: 64 + bottomInset,
      paddingBottom: bottomInset,
      paddingTop: 6,
      elevation: 0,
    }),
    [bottomInset, theme.surface, theme.borderSubtle],
  );

  return (
    <Tabs
      backBehavior="initialRoute"
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: theme.brand,
        tabBarInactiveTintColor: theme.textSecondary,
        tabBarStyle,
        tabBarLabel: ({ focused, children }) => (
          <Text
            style={[
              styles.tabLabel,
              { color: focused ? theme.brand : theme.textSecondary },
              focused && styles.tabLabelActive,
            ]}
            numberOfLines={1}
          >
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
          tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={AppIcons.home} />,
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
          tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={AppIcons.sites} />,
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
          tabBarIcon: ({ focused }) => <TabIcon focused={focused} IconComponent={AppIcons.reports} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        listeners={() => ({
          tabPress: () => {
            resetExitAttempt({ dismissToast: true });
            handleProfileTabPress();
          },
        })}
        options={{
          title: 'Profile',
          tabBarIcon: ({ focused }) => <ProfileTabIcon focused={focused} />,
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
  avatarIconPill: {
    paddingVertical: 2,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
    letterSpacing: 0.1,
  },
  tabLabelActive: {
    fontWeight: '600',
  },
});
