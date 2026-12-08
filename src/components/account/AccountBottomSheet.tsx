import React, { useState, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Switch } from 'react-native';
import { Image } from 'expo-image';
import Constants from 'expo-constants';
import { useRouter, usePathname } from 'expo-router';
import { User, Lock, Fingerprint, Clock, Info, LogOut, Check } from 'lucide-react-native';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { SettingsGroup, SettingsRow } from '@/components/ui/SettingsRow';
import { useAuth } from '@/providers/AuthProvider';
import { useAppLock } from '@/providers/AppLockProvider';
import { AutoLockTimeout, VALID_AUTO_LOCK_TIMEOUTS, appLockService } from '@/services/appLock';
import { getUserDisplayProfile } from '@/lib/accountIdentity';
import { normalizeAppPath, safePush } from '@/lib/navigationHistory';
import { Colors, IconSizes, Radius, Spacing, TouchTargets, Typography } from '@/constants/theme';

export interface AccountBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  onRequestSignOut: () => void;
  onSecurityDialog: (dialog: { title: string; message: string }) => void;
}

export function AccountBottomSheet({
  visible,
  onClose,
  onRequestSignOut,
  onSecurityDialog,
}: AccountBottomSheetProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { session } = useAuth();
  const { settings: lockSettings, updateSettings, isUpdatingSettings } = useAppLock();
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const [showTimeoutOptions, setShowTimeoutOptions] = useState(false);
  const lockOpInFlightRef = useRef(false);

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

  const toggleAppLock = useCallback(
    async (enabled: boolean) => {
      if (lockOpInFlightRef.current || isUpdatingSettings) return;
      lockOpInFlightRef.current = true;
      try {
        const result = await updateSettings({ enabled });
        if (!result.success) {
          onSecurityDialog({
            title: result.cancelled ? 'Authentication Cancelled' : 'Authentication Required',
            message:
              result.error ||
              (enabled
                ? 'You must authenticate to enable App Lock.'
                : 'You must authenticate to disable App Lock.'),
          });
        } else if (!enabled) {
          setShowTimeoutOptions(false);
        }
      } finally {
        lockOpInFlightRef.current = false;
      }
    },
    [isUpdatingSettings, onSecurityDialog, updateSettings],
  );

  const toggleBiometric = useCallback(
    async (biometric: boolean) => {
      if (lockOpInFlightRef.current || isUpdatingSettings) return;
      lockOpInFlightRef.current = true;
      try {
        if (biometric) {
          const available = await appLockService.isBiometricAvailable();
          if (!available) {
            onSecurityDialog({
              title: 'Biometrics Unavailable',
              message:
                'Device biometrics are not configured. Device passcode will continue to protect App Lock.',
            });
            return;
          }
        }
        const result = await updateSettings({ biometric });
        if (!result.success) {
          onSecurityDialog({
            title: result.cancelled ? 'Authentication Cancelled' : 'Authentication Required',
            message: result.error || 'Authentication is required to update biometric settings.',
          });
        }
      } finally {
        lockOpInFlightRef.current = false;
      }
    },
    [isUpdatingSettings, onSecurityDialog, updateSettings],
  );

  const selectAutoLockTimeout = useCallback(
    async (timeout: AutoLockTimeout) => {
      setShowTimeoutOptions(false);
      if (lockOpInFlightRef.current || isUpdatingSettings || timeout === lockSettings.timeout) {
        return;
      }
      lockOpInFlightRef.current = true;
      try {
        const result = await updateSettings({ timeout });
        if (!result.success) {
          onSecurityDialog({
            title: result.cancelled ? 'Authentication Cancelled' : 'Authentication Required',
            message: result.error || 'Authentication is required to change the auto-lock timeout.',
          });
        }
      } finally {
        lockOpInFlightRef.current = false;
      }
    },
    [isUpdatingSettings, lockSettings.timeout, onSecurityDialog, updateSettings],
  );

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

        {/* Security Section */}
        <SettingsGroup title="Security">
          <SettingsRow
            icon={<Lock size={IconSizes.sm} color={Colors.light.brand} strokeWidth={2} />}
            iconBgColor={Colors.light.brandBg}
            title="App Lock"
            subtitle="Biometric protection"
            value={
              <Switch
                accessibilityLabel="App Lock"
                value={lockSettings.enabled}
                onValueChange={(val) => {
                  void toggleAppLock(val);
                }}
                disabled={isUpdatingSettings}
                trackColor={{ false: Colors.light.border, true: Colors.light.brand }}
                thumbColor={Colors.light.surface}
              />
            }
            showChevron={false}
            hideDivider={!lockSettings.enabled}
          />
          {lockSettings.enabled && (
            <>
              <SettingsRow
                icon={<Fingerprint size={IconSizes.sm} color={Colors.light.primary} strokeWidth={2} />}
                iconBgColor={Colors.light.primaryBg}
                title="Biometric Authentication"
                value={
                  <Switch
                    accessibilityLabel="Biometric Authentication"
                    value={lockSettings.biometric}
                    onValueChange={(val) => {
                      void toggleBiometric(val);
                    }}
                    disabled={isUpdatingSettings}
                    trackColor={{ false: Colors.light.border, true: Colors.light.brand }}
                    thumbColor={Colors.light.surface}
                  />
                }
                showChevron={false}
              />
              <SettingsRow
                icon={<Clock size={IconSizes.sm} color={Colors.light.warning} strokeWidth={2} />}
                iconBgColor={Colors.light.warningBg}
                title="Auto Lock"
                value={lockSettings.timeout}
                onPress={() => {
                  if (!isUpdatingSettings) {
                    setShowTimeoutOptions((prev) => !prev);
                  }
                }}
                hideDivider={!showTimeoutOptions}
              />
              {showTimeoutOptions && (
                <View style={styles.timeoutList}>
                  {VALID_AUTO_LOCK_TIMEOUTS.map((option) => {
                    const isSelected = lockSettings.timeout === option;
                    return (
                      <Pressable
                        key={option}
                        accessibilityRole="button"
                        accessibilityLabel={`Auto Lock ${option}`}
                        onPress={() => {
                          void selectAutoLockTimeout(option);
                        }}
                        style={({ pressed }) => [
                          styles.timeoutOption,
                          isSelected && styles.timeoutOptionSelected,
                          pressed && styles.timeoutOptionPressed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.timeoutOptionText,
                            isSelected && styles.timeoutOptionTextSelected,
                          ]}
                        >
                          {option}
                        </Text>
                        {isSelected && <Check size={16} color={Colors.light.brand} strokeWidth={2.2} />}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </>
          )}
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
  timeoutList: {
    backgroundColor: Colors.light.background,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.xs,
  },
  timeoutOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: TouchTargets.min,
    paddingHorizontal: Spacing.smd,
    borderRadius: Radius.md,
  },
  timeoutOptionSelected: {
    backgroundColor: Colors.light.selectedBg,
  },
  timeoutOptionPressed: {
    opacity: 0.78,
  },
  timeoutOptionText: {
    ...Typography.body,
    color: Colors.light.text,
  },
  timeoutOptionTextSelected: {
    fontWeight: '600',
    color: Colors.light.brand,
  },
  versionText: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
});
