import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Modal, Pressable, KeyboardAvoidingView, Platform, Clipboard } from 'react-native';
import { LogOut, User, Mail, Info, ShieldCheck, Copy, Check } from 'lucide-react-native';

import { useAuth } from '@/providers/AuthProvider';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SettingsGroup, SettingsRow } from '@/components/ui/SettingsRow';
import { ProfileSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { SignOutConfirmDialog } from '@/components/auth/SignOutConfirmDialog';
import { TextField } from '@/components/ui/TextField';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/lib/supabase';
import { resolveVerifiedUserId, selectActiveVerifiedUserId } from '@/lib/accountIdentity';
import { toast } from '@/lib/toast';
import { appDialog } from '@/lib/appDialog';
import { Colors, Spacing, Typography, Radius, IconSizes, Shadows, TouchTargets } from '@/constants/theme';

export default function ProfileScreen() {
  const { session, loading: authLoading, signOut } = useAuth();
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [showNameEditor, setShowNameEditor] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);
  const [identityState, setIdentityState] = useState<{
    sessionUserId: string | null;
    verifiedUserId: string | null;
  }>({ sessionUserId: null, verifiedUserId: null });
  const [copiedState, setCopiedState] = useState<{ userId: string | null; copied: boolean }>({
    userId: null,
    copied: false,
  });
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const user = session?.user;
  const activeVerifiedUserId = selectActiveVerifiedUserId(identityState.verifiedUserId, session);
  const isValidatingIdentity = Boolean(
    session?.user?.id && identityState.sessionUserId !== session.user.id,
  );
  const copiedUserId = Boolean(
    copiedState.copied && activeVerifiedUserId && copiedState.userId === activeVerifiedUserId,
  );

  useEffect(() => {
    const currentSessionUserId = session?.user?.id ?? null;
    if (!currentSessionUserId) return;

    let active = true;
    resolveVerifiedUserId(supabase, session).then((result) => {
      if (!active) return;
      setIdentityState({
        sessionUserId: currentSessionUserId,
        verifiedUserId: result.status === 'verified' ? result.userId : null,
      });
    });

    return () => {
      active = false;
    };
  }, [session]);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current) {
        clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  const handleCopyUserId = async () => {
    if (!activeVerifiedUserId) return;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeVerifiedUserId);
      } else {
        Clipboard.setString(activeVerifiedUserId);
      }
      setCopiedState({ userId: activeVerifiedUserId, copied: true });
      if (copyResetTimerRef.current) clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = setTimeout(() => {
        setCopiedState({ userId: null, copied: false });
      }, 2000);
      toast.success('User ID copied');
    } catch {
      toast.error('Copy failed', 'Unable to copy User ID to clipboard.');
    }
  };

  const rawName = user?.user_metadata?.full_name || user?.user_metadata?.name;
  const email = user?.email || 'Authenticated User';
  const displayName = rawName || (user?.email ? user.email.split('@')[0] : 'Team Member');
  const provider = user?.app_metadata?.provider || 'Email';

  const initials = displayName
    .split(' ')
    .map((part: string) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'GR';

  const handleConfirmSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await signOut();
      setShowSignOutConfirm(false);
    } catch (err) {
      toast.error('Sign Out Failed', err instanceof Error ? err.message : 'Unable to sign out.');
    } finally {
      setIsSigningOut(false);
    }
  };

  const openNameEditor = () => {
    setNameInput(displayName);
    setShowNameEditor(true);
  };

  const handleSaveName = async () => {
    if (isSavingName) return;
    const fullName = nameInput.trim().replace(/\s+/g, ' ');
    if (!fullName) {
      toast.error('Name required', 'Enter your full name to continue.');
      return;
    }

    setIsSavingName(true);
    try {
      const { error } = await supabase.auth.updateUser({
        data: { full_name: fullName, name: fullName },
      });

      if (error) {
        toast.error('Unable to update name', error.message);
        return;
      }

      setShowNameEditor(false);
      toast.success('Name updated');
    } catch (err) {
      toast.error(
        'Unable to update name',
        err instanceof Error ? err.message : 'Something went wrong while updating your name.'
      );
    } finally {
      setIsSavingName(false);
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
      <ScreenHeader title="Profile" showBack />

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
                <Text style={styles.mainAvatarText}>{initials}</Text>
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

            <SettingsGroup title="Account Information">
              <View style={styles.identityRow}>
                <View style={styles.identityLeft}>
                  <View style={styles.identityIcon}>
                    <ShieldCheck size={IconSizes.sm} color={Colors.light.brand} />
                  </View>
                  <View style={styles.identityText}>
                    <Text style={styles.identityLabel}>User ID</Text>
                    <Text
                      style={styles.identityValue}
                      selectable={Boolean(activeVerifiedUserId)}
                      numberOfLines={1}
                      ellipsizeMode="middle"
                    >
                      {activeVerifiedUserId || (isValidatingIdentity ? 'Validating...' : 'Unavailable')}
                    </Text>
                  </View>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Copy User ID"
                  disabled={!activeVerifiedUserId}
                  onPress={() => void handleCopyUserId()}
                  style={({ pressed }) => [
                    styles.copyBtn,
                    !activeVerifiedUserId && styles.copyBtnDisabled,
                    pressed && activeVerifiedUserId && styles.copyBtnPressed,
                  ]}
                >
                  {copiedUserId ? (
                    <Check size={14} color={Colors.light.success} />
                  ) : (
                    <Copy size={14} color={Colors.light.brand} />
                  )}
                  <Text style={[styles.copyBtnText, copiedUserId && styles.copyBtnTextCopied]}>
                    {copiedUserId ? 'Copied' : 'Copy'}
                  </Text>
                </Pressable>
              </View>
            </SettingsGroup>
          </>
        )}

        <SettingsGroup title="App">
          <SettingsRow
            icon={<Info size={IconSizes.sm} color={Colors.light.textSecondary} />}
            title="Version"
            value="1.0.0"
            showChevron={false}
            hideDivider
          />
        </SettingsGroup>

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
    padding: Spacing.lg,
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
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    minHeight: TouchTargets.min,
    gap: Spacing.md,
  },
  identityLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  identityIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.brandBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
  },
  identityText: {
    flex: 1,
    minWidth: 0,
  },
  identityLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: Colors.light.text,
  },
  identityValue: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: 36,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  copyBtnDisabled: {
    opacity: 0.5,
  },
  copyBtnPressed: {
    opacity: 0.75,
  },
  copyBtnText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.brand,
  },
  copyBtnTextCopied: {
    color: Colors.light.success,
  },
});
