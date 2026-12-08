import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Modal, Pressable, KeyboardAvoidingView, Platform } from 'react-native';
import { Image } from 'expo-image';
import { LogOut, User, Mail } from 'lucide-react-native';

import { useAuth } from '@/providers/AuthProvider';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SettingsGroup, SettingsRow } from '@/components/ui/SettingsRow';
import { ProfileSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { SignOutConfirmDialog } from '@/components/auth/SignOutConfirmDialog';
import { TextField } from '@/components/ui/TextField';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/lib/supabase';
import { getUserDisplayProfile } from '@/lib/accountIdentity';
import { toast } from '@/lib/toast';
import { appDialog } from '@/lib/appDialog';
import { Colors, LayoutTokens, Spacing, Typography, Radius, IconSizes, Shadows } from '@/constants/theme';

export default function ProfileScreen() {
  const { session, loading: authLoading, signOut } = useAuth();
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [showNameEditor, setShowNameEditor] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const signingOutRef = useRef(false);
  const savingNameRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const user = session?.user;
  const { displayName, email, initials, avatarUrl } = getUserDisplayProfile(user);
  const provider = user?.app_metadata?.provider || 'Email';
  const showAvatarImage = Boolean(avatarUrl && failedAvatarUrl !== avatarUrl);

  const handleConfirmSignOut = async () => {
    if (signingOutRef.current || isSigningOut) return;
    signingOutRef.current = true;
    setIsSigningOut(true);
    try {
      await signOut();
      if (mountedRef.current) setShowSignOutConfirm(false);
    } catch (err) {
      if (mountedRef.current) {
        toast.error('Sign Out Failed', err instanceof Error ? err.message : 'Unable to sign out.', undefined, 'profile-signout-err');
      }
    } finally {
      signingOutRef.current = false;
      if (mountedRef.current) setIsSigningOut(false);
    }
  };

  const openNameEditor = () => {
    setNameInput(displayName);
    setShowNameEditor(true);
  };

  const handleSaveName = async () => {
    if (savingNameRef.current || isSavingName) return;
    const fullName = nameInput.trim().replace(/\s+/g, ' ');
    if (!fullName) {
      toast.error('Name required', 'Enter your full name to continue.', undefined, 'profile-name-required');
      return;
    }

    savingNameRef.current = true;
    setIsSavingName(true);
    try {
      const { error } = await supabase.auth.updateUser({
        data: { full_name: fullName, name: fullName },
      });

      if (!mountedRef.current) return;
      if (error) {
        toast.error('Unable to update name', error.message, undefined, 'profile-name-err');
        return;
      }

      setShowNameEditor(false);
      toast.success('Name updated', undefined, undefined, `profile-name-updated:${Date.now()}`);
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Unable to update name',
          err instanceof Error ? err.message : 'Something went wrong while updating your name.',
          undefined,
          `profile-name-err:${Date.now()}`
        );
      }
    } finally {
      savingNameRef.current = false;
      if (mountedRef.current) setIsSavingName(false);
    }
  };

  const handleCloseNameEditor = () => {
    if (isSavingName) return;
    if (nameInput.trim() === displayName) {
      setShowNameEditor(false);
      return;
    }
    appDialog.alert(
      'Discard Changes?',
      'You have unsaved changes. Are you sure you want to leave?',
      [
        { text: 'Keep Editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => setShowNameEditor(false) },
      ],
      'warning'
    );
  };

  return (
    <ScreenWrapper>
      <ScreenHeader title="Profile" showBack fallback="/(app)/more" />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {authLoading && !user ? (
          <ProfileSkeleton />
        ) : (
          <>
            {/* Main Avatar Section */}
            <View style={styles.avatarSection}>
              <View style={styles.mainAvatar}>
                {showAvatarImage && avatarUrl ? (
                  <Image
                    source={{ uri: avatarUrl }}
                    style={styles.mainAvatarImage}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={150}
                    onError={() => setFailedAvatarUrl(avatarUrl)}
                    accessibilityLabel={`${displayName} profile picture`}
                  />
                ) : (
                  <Text style={styles.mainAvatarText}>{initials}</Text>
                )}
              </View>
              <Text style={styles.mainName}>{displayName}</Text>
              <Text style={styles.mainEmail}>{email}</Text>
              <View style={styles.providerBadge}>
                <Text style={styles.providerText}>
                  {provider === 'google' ? 'Google Authenticated' : `${provider} Authenticated`}
                </Text>
              </View>
            </View>

            <SettingsGroup title="Account">
              <SettingsRow
                icon={<User size={IconSizes.sm} color={Colors.light.textSecondary} />}
                title="Full Name"
                value={displayName}
                onPress={openNameEditor}
              />
              <SettingsRow
                icon={<Mail size={IconSizes.sm} color={Colors.light.textSecondary} />}
                title="Email"
                value={email}
                showChevron={false}
                hideDivider
              />
            </SettingsGroup>
          </>
        )}

        <SettingsGroup>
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

      <Modal
        visible={showNameEditor}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => handleCloseNameEditor()}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalRoot}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => handleCloseNameEditor()}
          >
            <Pressable style={styles.editorCard} onPress={(event) => event.stopPropagation()}>
              <Text style={styles.editorTitle}>Edit name</Text>
              <Text style={styles.editorHint}>This name will appear on your home page and profile.</Text>
              <TextField
                value={nameInput}
                onChangeText={setNameInput}
                placeholder="Full name"
                autoCapitalize="words"
                autoCorrect={false}
                autoFocus
                maxLength={60}
                editable={!isSavingName}
                onSubmitEditing={handleSaveName}
              />
              <View style={styles.editorActions}>
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => handleCloseNameEditor()}
                  disabled={isSavingName}
                  style={styles.editorButton}
                />
                <Button
                  title="Save"
                  onPress={handleSaveName}
                  loading={isSavingName}
                  disabled={!nameInput.trim() || nameInput.trim() === displayName}
                  style={styles.editorButton}
                />
              </View>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: LayoutTokens.screenHorizontal,
    paddingBottom: Spacing.md,
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: Spacing.md,
    marginTop: Spacing.md,
  },
  mainAvatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: Colors.light.brandBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
    marginBottom: Spacing.md,
    overflow: 'hidden',
  },
  mainAvatarImage: {
    width: '100%',
    height: '100%',
  },
  mainAvatarText: {
    color: Colors.light.brand,
    ...Typography.display,
  },
  mainName: {
    ...Typography.pageTitle,
    color: Colors.light.text,
    marginBottom: 4,
  },
  mainEmail: {
    ...Typography.body,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.md,
  },
  providerBadge: {
    backgroundColor: Colors.light.surfaceMuted,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: Radius.sm,
  },
  providerText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  modalRoot: {
    flex: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  editorCard: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    ...Shadows.lg,
  },
  editorTitle: {
    ...Typography.sectionTitle,
    color: Colors.light.text,
    marginBottom: Spacing.xs,
  },
  editorHint: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.md,
  },
  editorActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.lg,
  },
  editorButton: {
    flex: 1,
  },
});
