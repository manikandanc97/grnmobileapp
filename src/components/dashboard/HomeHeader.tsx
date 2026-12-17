import React from 'react';
import { View, Pressable } from 'react-native';
import { Bell } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { useNotifications } from '@/hooks/useNotifications';
import { BrandMark } from '@/components/brand/BrandMark';
import { ProfileAvatarButton } from '@/components/ui/ProfileAvatarButton';
import { HeaderTokens } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

interface Props {
  onNotificationPress?: () => void;
}

export function HomeHeader({ onNotificationPress }: Props) {
  const router = useRouter();
  const theme = useTheme();
  const { unreadCount } = useNotifications();

  return (
    <View className="flex-row justify-between items-center px-header-px py-header-py gap-sm bg-background border-b border-border">
      <View className="flex-1 flex-row items-center min-w-0">
        <BrandMark size={30} />
      </View>

      <View className="flex-row gap-sm">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Notifications, ${unreadCount} unread`}
          hitSlop={4}
          onPress={onNotificationPress ?? (() => safePush(router, '/(app)/more/notifications'))}
          className="w-touch-min h-touch-min rounded-md bg-surface border border-border items-center justify-center active:opacity-70"
        >
          <Bell size={HeaderTokens.iconSize} color={theme.brand} strokeWidth={HeaderTokens.strokeWidth} />
          {unreadCount > 0 && (
            <View className="absolute right-2.5 top-2.5 w-1.5 h-1.5 rounded-full bg-accent" />
          )}
        </Pressable>

        <ProfileAvatarButton size={40} />
      </View>
    </View>
  );
}
