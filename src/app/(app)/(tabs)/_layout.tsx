import { Radius, IconSizes, IconStrokeWidths, Spacing } from '@/constants/theme';
import { MotionDurations, MotionScales, MotionEasings } from '@/constants/motion';
import React, { useEffect, useMemo } from 'react';
import { Tabs } from 'expo-router';
import { View, Text, StyleSheet, Platform } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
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

function TabIconPill({
  focused,
  isAvatar = false,
  children,
}: {
  focused: boolean;
  isAvatar?: boolean;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(focused ? 1 : 0);

  useEffect(() => {
    const duration = reducedMotion ? MotionDurations.reducedMotion : MotionDurations.tabIndicator;
    progress.value = withTiming(focused ? 1 : 0, {
      duration,
      easing: MotionEasings.standard,
    });
  }, [focused, reducedMotion, progress]);

  const pillAnimatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      {
        scaleX: MotionScales.tabPillInactive + (1 - MotionScales.tabPillInactive) * progress.value,
      },
    ],
  }));

  return (
    <View style={[styles.iconPill, isAvatar && styles.avatarIconPill]}>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.iconPillBackdrop,
          { backgroundColor: theme.selectedBg },
          pillAnimatedStyle,
        ]}
      />
      {children}
    </View>
  );
}

function TabIcon({ focused, IconComponent }: { focused: boolean; IconComponent: LucideIcon }) {
  const theme = useTheme();
  return (
    <TabIconPill focused={focused}>
      <IconComponent
        size={IconSizes.lg}
        color={focused ? theme.brand : theme.textSecondary}
        strokeWidth={IconStrokeWidths.regular}
      />
    </TabIconPill>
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
    <TabIconPill focused={focused} isAvatar>
      <UserAvatar
        avatarUrl={avatarUrl}
        initials={initials}
        size={IconSizes.lg + Spacing.xs}
        borderColor={focused ? theme.primary : theme.borderStrong}
        initialsColor={focused ? theme.primary : theme.brand}
      />
    </TabIconPill>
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
          tabBarIcon: ({ focused }) => (
            <ProfileTabIcon focused={focused} avatarUrl={avatarUrl} initials={initials} />
          ),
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
    overflow: 'hidden',
  },
  iconPillBackdrop: {
    borderRadius: Radius.full,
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
