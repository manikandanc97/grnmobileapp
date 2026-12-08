import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { Bell } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { useNotifications } from '@/hooks/useNotifications';
import { BrandMark } from '@/components/brand/BrandMark';
import { ProfileAvatarButton } from '@/components/ui/ProfileAvatarButton';
import { Colors, HeaderTokens, Spacing, Radius, TouchTargets } from '@/constants/theme';

interface Props {
  onNotificationPress?: () => void;
}

export function HomeHeader({ onNotificationPress }: Props) {
  const router = useRouter();
  const { unreadCount } = useNotifications();

  return (
    <View style={styles.header}>
      <View style={styles.brandWrap}>
        <BrandMark size={30} />
      </View>

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Notifications, ${unreadCount} unread`}
          hitSlop={4}
          onPress={onNotificationPress ?? (() => safePush(router, '/(app)/more/notifications'))}
          style={({ pressed }) => [styles.control, pressed && styles.pressed]}
        >
          <Bell size={HeaderTokens.iconSize} color={Colors.light.brand} strokeWidth={HeaderTokens.strokeWidth} />
          {unreadCount > 0 && <View style={styles.dot} />}
        </Pressable>

        <ProfileAvatarButton size={40} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: HeaderTokens.paddingHorizontal,
    paddingVertical: HeaderTokens.paddingVertical,
    gap: Spacing.sm,
    backgroundColor: Colors.light.background,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  brandWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  control: {
    width: TouchTargets.min,
    height: TouchTargets.min,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    position: 'absolute',
    right: 10,
    top: 9,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.light.accent,
  },
  pressed: {
    opacity: 0.7,
  },
});
