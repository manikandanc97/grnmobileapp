import React, { useState } from 'react';
import { StyleSheet, ScrollView, Switch, Modal, View, Text, Pressable } from 'react-native';
import { Info, LogOut, Lock, Fingerprint, Clock, User, Bell, Check, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '@/providers/AuthProvider';
import { useAppLock } from '@/providers/AppLockProvider';
import { AutoLockTimeout, VALID_AUTO_LOCK_TIMEOUTS, appLockService } from '@/services/appLock';

import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SettingsGroup, SettingsRow } from '@/components/ui/SettingsRow';
import { SignOutConfirmDialog } from '@/components/auth/SignOutConfirmDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { Colors, Spacing, IconSizes, Radius, Typography, TouchTargets } from '@/constants/theme';

export default function SettingsTabScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, signOut } = useAuth();
  const { settings: lockSettings, updateSettings, isUpdatingSettings } = useAppLock();
  const user = session?.user;
  const rawName = user?.user_metadata?.full_name || user?.user_metadata?.name;
  const displayName = rawName || (user?.email ? user.email.split('@')[0] : 'Team Member');

  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [showAutoLockModal, setShowAutoLockModal] = useState(false);
  const [authDialog, setAuthDialog] = useState<{ title: string; message: string } | null>(null);

  const handleConfirmSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOut();
      setShowSignOutConfirm(false);
    } catch {
      setIsSigningOut(false);
    }
  };

  const toggleAppLock = async (enabled: boolean) => {
    if (isUpdatingSettings) return;
    const result = await updateSettings({ enabled });
    if (!result.success) {
      setAuthDialog({
        title: result.cancelled ? 'Authentication Cancelled' : 'Authentication Required',
        message:
          result.error ||
          (enabled
            ? 'You must authenticate to enable App Lock.'
            : 'You must authenticate to disable App Lock.'),
      });
    }
  };

  const toggleBiometric = async (biometric: boolean) => {
    if (isUpdatingSettings) return;
    if (biometric) {
      const available = await appLockService.isBiometricAvailable();
      if (!available) {
        setAuthDialog({
          title: 'Biometrics Unavailable',
          message:
            'Device biometrics are not configured. Device passcode will continue to protect App Lock.',
        });
        return;
      }
    }
    const result = await updateSettings({ biometric });
    if (!result.success) {
      setAuthDialog({
        title: result.cancelled ? 'Authentication Cancelled' : 'Authentication Required',
        message: result.error || 'Authentication is required to update biometric settings.',
      });
    }
  };

  const selectAutoLockTimeout = async (timeout: AutoLockTimeout) => {
    setShowAutoLockModal(false);
    if (isUpdatingSettings || timeout === lockSettings.timeout) return;
    const result = await updateSettings({ timeout });
    if (!result.success) {
      setAuthDialog({
        title: result.cancelled ? 'Authentication Cancelled' : 'Authentication Required',
        message: result.error || 'Authentication is required to change the auto-lock timeout.',
      });
    }
  };

  return (
    <ScreenWrapper>
      <ScreenHeader title="Settings" subtitle="Account & preferences" showMenu showSearch />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <SettingsGroup title="Account & Profile">
          <SettingsRow
            icon={<User size={IconSizes.sm} color={Colors.light.brand} />}
            iconBgColor={Colors.light.brandBg}
            title="Profile"
            subtitle={displayName}
            onPress={() => router.push('/(app)/more/profile' as never)}
          />
          <SettingsRow
            icon={<Bell size={IconSizes.sm} color={Colors.light.brand} />}
            iconBgColor={Colors.light.brandBg}
            title="Notifications"
            onPress={() => router.push('/(app)/more/notifications' as never)}
            hideDivider
          />
        </SettingsGroup>

        <SettingsGroup title="Security">
          <SettingsRow
            icon={<Lock size={IconSizes.sm} color={Colors.light.brand} />}
            iconBgColor={Colors.light.brand + '20'}
            title="App Lock"
            value={
              <Switch
                value={lockSettings.enabled}
                onValueChange={toggleAppLock}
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
                icon={<Fingerprint size={IconSizes.sm} color={Colors.light.primary} />}
                iconBgColor={Colors.light.primaryBg}
                title="Biometric Authentication"
                value={
                  <Switch
                    value={lockSettings.biometric}
                    onValueChange={toggleBiometric}
                    disabled={isUpdatingSettings}
                    trackColor={{ false: Colors.light.border, true: Colors.light.brand }}
                    thumbColor={Colors.light.surface}
                  />
                }
                showChevron={false}
              />
              <SettingsRow
                icon={<Clock size={IconSizes.sm} color={Colors.light.warning} />}
                iconBgColor={Colors.light.warningBg}
                title="Auto Lock"
                value={lockSettings.timeout}
                onPress={() => {
                  if (!isUpdatingSettings) setShowAutoLockModal(true);
                }}
                hideDivider
              />
            </>
          )}
        </SettingsGroup>

        <SettingsGroup title="App">
          <SettingsRow
            icon={<Info size={IconSizes.sm} color={Colors.light.textSecondary} />}
            iconBgColor={Colors.light.surfaceMuted}
            title="About GRN"
            hideDivider
            onPress={() => router.push('/(app)/more/about' as never)}
          />
        </SettingsGroup>

        <SettingsGroup title="Session">
          <SettingsRow
            icon={<LogOut size={IconSizes.sm} color={Colors.light.error} />}
            iconBgColor={Colors.light.errorBg}
            title="Sign Out"
            onPress={() => setShowSignOutConfirm(true)}
            isDestructive
            hideDivider
          />
        </SettingsGroup>
      </ScrollView>

      <SignOutConfirmDialog
        visible={showSignOutConfirm}
        userName={displayName}
        userEmail={user?.email}
        loading={isSigningOut}
        onConfirm={handleConfirmSignOut}
        onCancel={() => setShowSignOutConfirm(false)}
      />

      <ErrorDialog
        visible={Boolean(authDialog)}
        title={authDialog?.title || 'Authentication Required'}
        message={authDialog?.message || ''}
        closeText="OK"
        onClose={() => setAuthDialog(null)}
      />

      <Modal
        visible={showAutoLockModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAutoLockModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismiss} onPress={() => setShowAutoLockModal(false)} />
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, Spacing.lg) }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Auto Lock Timeout</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close Auto Lock options"
                onPress={() => setShowAutoLockModal(false)}
                style={styles.modalCloseBtn}
              >
                <X size={20} color={Colors.light.textSecondary} />
              </Pressable>
            </View>
            {VALID_AUTO_LOCK_TIMEOUTS.map((option) => {
              const isSelected = lockSettings.timeout === option;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityLabel={`Auto Lock ${option}`}
                  onPress={() => void selectAutoLockTimeout(option)}
                  style={({ pressed }) => [
                    styles.modalOption,
                    isSelected && styles.modalOptionSelected,
                    pressed && styles.modalOptionPressed,
                  ]}
                >
                  <Text style={[styles.modalOptionText, isSelected && styles.modalOptionTextSelected]}>
                    {option}
                  </Text>
                  {isSelected && <Check size={18} color={Colors.light.brand} />}
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: Colors.light.backdrop,
  },
  modalDismiss: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: Radius['2xl'],
    borderTopRightRadius: Radius['2xl'],
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
  },
  modalTitle: {
    ...Typography.sectionTitle,
    color: Colors.light.text,
  },
  modalCloseBtn: {
    width: TouchTargets.min,
    height: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: TouchTargets.min,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    marginBottom: Spacing.xs,
  },
  modalOptionSelected: {
    backgroundColor: Colors.light.brandBg,
  },
  modalOptionPressed: {
    opacity: 0.8,
  },
  modalOptionText: {
    ...Typography.body,
    color: Colors.light.text,
  },
  modalOptionTextSelected: {
    fontWeight: '600',
    color: Colors.light.brand,
  },
});
