import { IconSizes, IconStrokeWidths, Spacing } from '@/constants/theme';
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

function TabIcon({
  focused,
  OutlineIcon,
  FilledIcon,
}: {
  focused: boolean;
  OutlineIcon: LucideIcon;
  FilledIcon: LucideIcon;
}) {
  const theme = useTheme();
  const IconComponent = focused ? FilledIcon : OutlineIcon;

  return (
    <View style={styles.iconContainer}>
      <IconComponent
        size={IconSizes.lg}
        color={focused ? theme.primary : theme.textMuted}
        strokeWidth={IconStrokeWidths.regular}
      />
    </View>
  );
}

function ProfileTabIcon({
  focused,
  avatarUrl,
  initials,
}: {
  focused: boolean;
  avatarUrl: string | null;
  initials: string;
}) {
  const theme = useTheme();

  return (
    <View style={[styles.iconContainer, styles.avatarIconContainer]}>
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
  const { session } = useAuth();
  const { initials, avatarUrl } = useMemo(
    () => getUserDisplayProfile(session?.user),
    [session?.user],
  );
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
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.textMuted,
        tabBarStyle,
        tabBarLabel: ({ focused, children }) => (
          <Text
            style={[
              styles.tabLabel,
              { color: focused ? theme.primary : theme.textMuted },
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
          tabBarIcon: ({ focused }) => (
            <TabIcon
              focused={focused}
              OutlineIcon={AppIcons.home}
              FilledIcon={AppIcons.homeFilled}
            />
          ),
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
          tabBarIcon: ({ focused }) => (
            <TabIcon
              focused={focused}
              OutlineIcon={AppIcons.sites}
              FilledIcon={AppIcons.sitesFilled}
            />
          ),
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
          tabBarIcon: ({ focused }) => (
            <TabIcon
              focused={focused}
              OutlineIcon={AppIcons.reports}
              FilledIcon={AppIcons.reportsFilled}
            />
          ),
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
          tabBarIcon: ({ focused }) => (
            <ProfileTabIcon focused={focused} avatarUrl={avatarUrl} initials={initials} />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 4,
    backgroundColor: 'transparent',
  },
  avatarIconContainer: {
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
