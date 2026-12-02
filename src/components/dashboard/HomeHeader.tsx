import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { Bell, Menu } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useNotifications } from '@/hooks/useNotifications';
import { useDrawer } from '@/providers/DrawerProvider';
import { BrandMark } from '@/components/brand/BrandMark';
import { Colors, Spacing, Radius } from '@/constants/theme';

interface Props {
  onNotificationPress?: () => void;
}

export function HomeHeader({ onNotificationPress }: Props) {
  const router = useRouter();
  const { unreadCount } = useNotifications();
  const { openDrawer } = useDrawer();

  return (
    <View style={styles.header}>
      <View style={styles.brandWrap}>
        <BrandMark size={30} />
      </View>

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Notifications, ${unreadCount} unread`}
          onPress={onNotificationPress ?? (() => router.push('/(app)/more/notifications'))}
          style={({ pressed }) => [styles.control, pressed && styles.pressed]}
        >
          <Bell size={19} color={Colors.light.brand} strokeWidth={1.9} />
          {unreadCount > 0 && <View style={styles.dot} />}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open navigation menu"
          onPress={openDrawer}
          style={({ pressed }) => [styles.control, pressed && styles.pressed]}
        >
          <Menu size={20} color={Colors.light.brand} strokeWidth={2} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm + 4,
    gap: 10,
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
    gap: 8,
  },
  control: {
    width: 42,
    height: 42,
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
