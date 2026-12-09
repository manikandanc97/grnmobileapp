import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { Image } from 'expo-image';
import Constants from 'expo-constants';
import { useRouter, usePathname } from 'expo-router';
import { User, Info, LogOut } from 'lucide-react-native';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { SettingsGroup, SettingsRow } from '@/components/ui/SettingsRow';
import { useAuth } from '@/providers/AuthProvider';
import { getUserDisplayProfile } from '@/lib/accountIdentity';
import { normalizeAppPath, safePush } from '@/lib/navigationHistory';
import { Colors, IconSizes, Radius, Spacing, Typography } from '@/constants/theme';

export interface AccountBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  onRequestSignOut: () => void;
}

export function AccountBottomSheet({
  visible,
  onClose,
  onRequestSignOut,
}: AccountBottomSheetProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { session } = useAuth();
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

  const { displayName, email, initials, avatarUrl } = getUserDisplayProfile(session?.user);
  const showAvatarImage = Boolean(avatarUrl && failedAvatarUrl !== avatarUrl);
  const appVersion = Constants.expoConfig?.version || '1.0.0';

  const navigateTo = useCallback(
    (route: string) => {
      const normalizedCurrent = normalizeAppPath(pathname);
      const normalizedTarget = normalizeAppPath(route);
      onClose();
      if (normalizedCurrent && normalizedCurrent === normalizedTarget) {
        return;
      }
      safePush(router, route);
    },
    [pathname, onClose, router],
  );

  const handleSignOutPress = useCallback(() => {
    onClose();
    onRequestSignOut();
  }, [onClose, onRequestSignOut]);

  return (
    <BottomSheetModal
      visible={visible}
      title="My Account"
      onClose={onClose}
      closeAccessibilityLabel="Close account menu"
      maxHeight="88%"
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        bounces={false}
      >
        {/* Account Header */}
        <View style={styles.accountCard}>
          <View style={styles.avatar}>
            {showAvatarImage && avatarUrl ? (
              <Image
                source={{ uri: avatarUrl }}
                style={styles.avatarImage}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={150}
                onError={() => setFailedAvatarUrl(avatarUrl)}
                accessibilityLabel={`${displayName} profile picture`}
              />
            ) : (
              <Text style={styles.initialsText}>{initials}</Text>
            )}
          </View>
          <View style={styles.accountInfo}>
            <Text style={styles.displayName} numberOfLines={1}>
              {displayName}
            </Text>
            <Text style={styles.email} numberOfLines={1}>
              {email}
            </Text>
          </View>
        </View>

        {/* Account Section */}
        <SettingsGroup title="Account">
          <SettingsRow
            icon={<User size={IconSizes.sm} color={Colors.light.brand} strokeWidth={2} />}
            iconBgColor={Colors.light.brandBg}
            title="My Profile"
            subtitle="View and edit account details"
            onPress={() => navigateTo('/(app)/more/profile')}
            hideDivider
          />
        </SettingsGroup>

        {/* Application Section */}
        <SettingsGroup title="Application">
          <SettingsRow
            icon={<Info size={IconSizes.sm} color={Colors.light.textSecondary} strokeWidth={2} />}
            iconBgColor={Colors.light.surfaceMuted}
            title="About GRN"
            subtitle="Application information"
            onPress={() => navigateTo('/(app)/more/about')}
            hideDivider
          />
        </SettingsGroup>

        {/* Session Section */}
        <SettingsGroup title="Session">
          <SettingsRow
            icon={<LogOut size={IconSizes.sm} color={Colors.light.error} strokeWidth={2} />}
            iconBgColor={Colors.light.errorBg}
            title="Sign Out"
            onPress={handleSignOutPress}
            isDestructive
            hideDivider
          />
        </SettingsGroup>

        {/* Version */}
        <Text style={styles.versionText}>Version {appVersion}</Text>
      </ScrollView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.sm,
  },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.background,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.md,
    gap: Spacing.smd,
    marginBottom: Spacing.md,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1.5,
    borderColor: Colors.light.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  initialsText: {
    ...Typography.sectionTitle,
    color: Colors.light.brand,
  },
  accountInfo: {
    flex: 1,
    minWidth: 0,
  },
  displayName: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  email: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  versionText: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
});
