import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SettingsGroup, SettingsRow } from '@/components/ui/SettingsRow';
import { SignOutConfirmDialog } from '@/components/auth/SignOutConfirmDialog';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ProfileAboutView, ProfileEditView } from '@/components/account/ProfileSubViews';
import { ProfileSyncView } from '@/components/account/ProfileSyncView';
import { useTheme } from '@/hooks/use-theme';
import { useProfileScreen } from '@/hooks/useProfileScreen';
import { IconSizes, Typography } from '@/constants/theme';

export default function ProfileScreen() {
  const router = useRouter();
  const theme = useTheme();
  const profile = useProfileScreen();
  const appVersion = Constants.expoConfig?.version || '1.0.0';

  const renderSyncBadge = () => {
    if (!profile.hydrated) return undefined;
    if (profile.failedCount > 0) {
      return <StatusBadge status={`${profile.failedCount} failed`} type="error" compact showDot={false} />;
    }
    if (profile.pendingCount > 0 || profile.syncStatus === 'auth_required') {
      return (
        <StatusBadge
          status={`${profile.pendingCount + profile.failedCount} pending`}
          type="warning"
          compact
          showDot={false}
        />
      );
    }
    return undefined;
  };

  const screenTitle =
    profile.activeView === 'edit'
      ? 'Edit Profile'
      : profile.activeView === 'sync'
        ? 'Data Synchronization'
        : profile.activeView === 'about'
          ? 'About App'
          : 'Profile';

  return (
    <ScreenWrapper>
      <ScreenHeader
        title={screenTitle}
        showBack={profile.activeView !== 'menu'}
        onBack={profile.activeView !== 'menu' ? profile.handleBackToMenu : undefined}
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <ScrollView
          className="flex-1 bg-background"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="none"
          contentContainerClassName="p-screen-x pb-xl"
        >
        {profile.activeView === 'menu' && (
          <>
            <View className="flex-row items-center bg-surface rounded-lg border border-border p-md gap-smd mb-md">
              <UserAvatar
                avatarUrl={profile.avatarUrl}
                initials={profile.initials}
                size={52}
                borderColor={theme.borderStrong}
                backgroundColor={theme.brandBg}
                initialsColor={theme.brand}
                initialsFontSize={Typography.sectionTitle.fontSize}
                accessibilityLabel={`${profile.displayName} profile picture`}
              />
              <View className="flex-1 min-w-0">
                <Text variant="large" className="text-heading" numberOfLines={1}>
                  {profile.displayName}
                </Text>
                <Text variant="muted" className="text-foreground-secondary mt-0.5" numberOfLines={1}>
                  {profile.email}
                </Text>
              </View>
            </View>

            <SettingsGroup title="Account">
              <SettingsRow
                icon={<AppIcon name="profile" size={IconSizes.sm} tone="brand" />}
                iconBgColor={theme.brandBg}
                title="Edit Profile"
                subtitle={profile.configuredDisplayName || 'Name not set'}
                onPress={profile.openEditProfile}
              />
              <SettingsRow
                icon={<AppIcon name="security" size={IconSizes.sm} tone="secondary" />}
                iconBgColor={theme.surfaceMuted}
                title="Sign-in Method"
                value={profile.signInMethod}
                showChevron={false}
                hideDivider
              />
            </SettingsGroup>

            <SettingsGroup title="Application">
              <SettingsRow
                icon={<AppIcon name="guide" size={IconSizes.sm} tone="brand" />}
                iconBgColor={theme.brandBg}
                title="App Guide"
                subtitle="Help, formulas & workflows"
                onPress={() => safePush(router, '/(app)/more/app-guide')}
              />
              <SettingsRow
                icon={<AppIcon name="sync" size={IconSizes.sm} tone="brand" />}
                iconBgColor={theme.brandBg}
                title="Data Synchronization"
                subtitle="Manage offline changes"
                value={renderSyncBadge()}
                onPress={() => profile.setActiveView('sync')}
              />
              <SettingsRow
                icon={<AppIcon name="info" size={IconSizes.sm} tone="secondary" />}
                iconBgColor={theme.surfaceMuted}
                title="About App"
                subtitle="Version & software updates"
                value={`v${appVersion}`}
                onPress={() => profile.setActiveView('about')}
                hideDivider
              />
            </SettingsGroup>

            <SettingsGroup title="Session">
              <SettingsRow
                icon={<AppIcon name="signOut" size={IconSizes.sm} tone="error" />}
                iconBgColor={theme.errorBg}
                title="Sign Out"
                onPress={() => profile.setShowSignOutConfirm(true)}
                isDestructive
                hideDivider
              />
            </SettingsGroup>

            <Text variant="muted" className="text-muted text-center mt-xs">
              Version {appVersion}
            </Text>
          </>
        )}

        {profile.activeView === 'edit' && (
          <ProfileEditView
            nameInput={profile.nameInput}
            displayName={profile.displayName}
            isSavingName={profile.isSavingName}
            onChangeName={profile.setNameInput}
            onCancel={profile.handleBackToMenu}
            onSave={() => void profile.handleSaveName()}
          />
        )}

        {profile.activeView === 'sync' && (
          <ProfileSyncView
            isOffline={profile.isOffline}
            isSyncing={profile.isSyncing}
            pendingCount={profile.pendingCount}
            failedCount={profile.failedCount}
            syncStatus={profile.syncStatus}
            failedOperations={profile.failedOperations}
            discardCandidate={profile.discardCandidate}
            isDiscarding={profile.isDiscarding}
            onRunManualSync={(mode) => void profile.runManualSync(mode)}
            onSelectDiscard={profile.setDiscardCandidate}
            onExecuteDiscard={() => void profile.executeDiscard()}
          />
        )}

        {profile.activeView === 'about' && <ProfileAboutView appVersion={appVersion} />}
        </ScrollView>
      </KeyboardAvoidingView>

      <SignOutConfirmDialog
        visible={profile.showSignOutConfirm}
        userName={profile.displayName}
        userEmail={profile.email}
        pendingOfflineCount={profile.pendingOfflineCount}
        loading={profile.isSigningOut}
        onConfirm={() => void profile.handleConfirmSignOut()}
        onCancel={() => {
          if (!profile.isSigningOut) profile.setShowSignOutConfirm(false);
        }}
      />
    </ScreenWrapper>
  );
}
