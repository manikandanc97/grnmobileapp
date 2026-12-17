import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import Constants from 'expo-constants';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { SettingsGroup, SettingsRow } from '@/components/ui/SettingsRow';
import { TextField } from '@/components/ui/TextField';
import { AppButton, Button } from '@/components/ui/Button';
import { BrandMark } from '@/components/brand/BrandMark';
import { formatEntityModule } from '@/components/ui/OfflineIndicator';
import { useAuth } from '@/providers/AuthProvider';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import { isPermanentSyncError } from '@/services/offlineSync';
import { supabase } from '@/lib/supabase';
import { getUserDisplayProfile } from '@/lib/accountIdentity';
import { appDialog } from '@/lib/appDialog';
import { createMutationAttemptId, toast } from '@/lib/toast';
import type { QueuedOperation } from '@/services/offlineQueue';
import { IconSizes, Spacing } from '@/constants/theme';

type SheetView = 'menu' | 'edit' | 'sync' | 'about';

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
  const theme = useTheme();
  const { session } = useAuth();
  const { isOffline } = useNetworkStatus();
  const {
    hydrated,
    hydratedUserId,
    isSyncing,
    pendingCount,
    failedCount,
    syncStatus,
    failedOperations,
    syncNow,
    retryFailedOperations,
    discardFailedOperation,
  } = useOfflineSync();

  const [activeView, setActiveView] = useState<SheetView>('menu');
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

  // Edit profile state
  const [nameInput, setNameInput] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);

  // Data sync discard confirmation state
  const [discardCandidate, setDiscardCandidate] = useState<QueuedOperation | null>(null);
  const [isDiscarding, setIsDiscarding] = useState(false);

  const mountedRef = useRef(true);
  const savingNameRef = useRef(false);
  const manualSyncRef = useRef(false);
  const activeHydratedUserIdRef = useRef(hydratedUserId);

  useEffect(() => {
    activeHydratedUserIdRef.current = hydratedUserId;
  }, [hydratedUserId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const user = session?.user;
  const { displayName, email, initials, avatarUrl } = getUserDisplayProfile(user);
  const showAvatarImage = Boolean(avatarUrl && failedAvatarUrl !== avatarUrl);
  const appVersion = Constants.expoConfig?.version || '1.0.0';
  const rawProvider = user?.app_metadata?.provider || 'email';
  const signInMethod =
    rawProvider === 'google' ? 'Google' : rawProvider === 'email' ? 'Email' : rawProvider;

  const resetAndClose = useCallback(() => {
    setActiveView('menu');
    setDiscardCandidate(null);
    onClose();
  }, [onClose]);

  const handleDismiss = useCallback(() => {
    if (isSavingName || isDiscarding) return;
    if (activeView === 'edit' && nameInput.trim() !== displayName) {
      appDialog.alert(
        'Discard Changes?',
        'You have unsaved changes. Are you sure you want to close?',
        [
          { text: 'Keep Editing', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: resetAndClose },
        ],
        'warning',
      );
      return;
    }
    resetAndClose();
  }, [activeView, displayName, isDiscarding, isSavingName, nameInput, resetAndClose]);

  const handleBackToMenu = useCallback(() => {
    if (isSavingName || isDiscarding) return;
    if (activeView === 'edit' && nameInput.trim() !== displayName) {
      appDialog.alert(
        'Discard Changes?',
        'You have unsaved changes. Are you sure you want to go back?',
        [
          { text: 'Keep Editing', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => setActiveView('menu'),
          },
        ],
        'warning',
      );
      return;
    }
    setDiscardCandidate(null);
    setActiveView('menu');
  }, [activeView, displayName, isDiscarding, isSavingName, nameInput]);

  const openEditProfile = useCallback(() => {
    setNameInput(displayName);
    setActiveView('edit');
  }, [displayName]);

  const handleSaveName = useCallback(async () => {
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

      setActiveView('menu');
      toast.success('Name updated', undefined, undefined, `profile-name-updated:${Date.now()}`);
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Unable to update name',
          err instanceof Error ? err.message : 'Something went wrong while updating your name.',
          undefined,
          `profile-name-err:${Date.now()}`,
        );
      }
    } finally {
      savingNameRef.current = false;
      if (mountedRef.current) setIsSavingName(false);
    }
  }, [isSavingName, nameInput]);

  const runManualSync = useCallback(
    async (mode: 'retry' | 'sync') => {
      if (manualSyncRef.current || isSyncing) return;
      const startUserId = activeHydratedUserIdRef.current;
      const attemptId = createMutationAttemptId('account-manual-sync');
      manualSyncRef.current = true;
      try {
        const res = mode === 'retry' ? await retryFailedOperations() : await syncNow();
        if (!mountedRef.current || activeHydratedUserIdRef.current !== startUserId) return;
        if (res.authExpired) {
          toast.error('Sign In Required', 'Please sign in again to sync pending changes.', undefined, attemptId);
        } else if (res.failed > 0) {
          const syncedPrefix = res.synced > 0 ? `${res.synced} synced, ` : '';
          toast.error(
            'Sync Failed',
            `${syncedPrefix}${res.failed} change${res.failed === 1 ? '' : 's'} could not sync.`,
            undefined,
            attemptId,
          );
        } else if (res.synced > 0 && res.remaining === 0) {
          toast.success(
            'Sync Complete',
            `${res.synced} change${res.synced === 1 ? '' : 's'} synced.`,
            undefined,
            attemptId,
          );
        } else if (res.remaining > 0) {
          toast.info(
            'Sync Pending',
            `${res.remaining} change${res.remaining === 1 ? '' : 's'} still waiting to sync.`,
            undefined,
            attemptId,
          );
        } else {
          toast.info('Up to Date', 'All changes are already synced.', undefined, attemptId);
        }
      } catch {
        if (mountedRef.current && activeHydratedUserIdRef.current === startUserId) {
          toast.error('Sync Failed', 'Unable to sync pending changes. Please try again.', undefined, attemptId);
        }
      } finally {
        manualSyncRef.current = false;
      }
    },
    [isSyncing, retryFailedOperations, syncNow],
  );

  const executeDiscard = useCallback(async () => {
    if (!discardCandidate || isDiscarding) return;
    const startUserId = activeHydratedUserIdRef.current;
    const targetId = discardCandidate.operation_id;
    const attemptId = createMutationAttemptId('account-discard-op');
    setIsDiscarding(true);
    try {
      await discardFailedOperation(targetId);
      if (!mountedRef.current || activeHydratedUserIdRef.current !== startUserId) return;
      setDiscardCandidate(null);
      toast.info('Change Discarded', 'Removed unsynchronized operation from queue.', undefined, attemptId);
    } finally {
      if (mountedRef.current) setIsDiscarding(false);
    }
  }, [discardCandidate, discardFailedOperation, isDiscarding]);

  const handleSignOutPress = useCallback(() => {
    resetAndClose();
    onRequestSignOut();
  }, [onRequestSignOut, resetAndClose]);

  const renderSyncBadge = () => {
    if (!hydrated) return undefined;
    if (failedCount > 0) {
      return (
        <View className="px-sm py-0.5 rounded-full bg-error-bg">
          <Text variant="muted" className="font-semibold text-error">
            {failedCount} failed
          </Text>
        </View>
      );
    }
    if (pendingCount > 0 || syncStatus === 'auth_required') {
      return (
        <View className="px-sm py-0.5 rounded-full bg-warning-bg">
          <Text variant="muted" className="font-semibold text-warning">
            {pendingCount + failedCount} pending
          </Text>
        </View>
      );
    }
    return undefined;
  };

  const sheetTitle =
    activeView === 'edit'
      ? 'Edit Profile'
      : activeView === 'sync'
        ? 'Data Synchronization'
        : activeView === 'about'
          ? 'About App'
          : 'My Account';

  return (
    <BottomSheetModal
      visible={visible}
      title={sheetTitle}
      onClose={handleDismiss}
      onBack={activeView !== 'menu' ? handleBackToMenu : undefined}
      backAccessibilityLabel="Back to My Account"
      closeAccessibilityLabel="Close account menu"
      maxHeight="88%"
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: Spacing.xs, paddingBottom: Spacing.sm }}
        bounces={false}
      >
        {activeView === 'menu' && (
          <>
            {/* Account Header */}
            <View className="flex-row items-center bg-background rounded-lg border border-border p-md gap-smd mb-md">
              <View className="w-13 h-13 rounded-full bg-brand-bg border-medium border-border-strong items-center justify-center overflow-hidden">
                {showAvatarImage && avatarUrl ? (
                  <Image
                    source={{ uri: avatarUrl }}
                    style={{ width: '100%', height: '100%' }}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={150}
                    onError={() => setFailedAvatarUrl(avatarUrl)}
                    accessibilityLabel={`${displayName} profile picture`}
                  />
                ) : (
                  <Text variant="h4" className="text-brand">
                    {initials}
                  </Text>
                )}
              </View>
              <View className="flex-1 min-w-0">
                <Text variant="large" className="text-heading" numberOfLines={1}>
                  {displayName}
                </Text>
                <Text variant="muted" className="text-foreground-secondary mt-0.5" numberOfLines={1}>
                  {email}
                </Text>
              </View>
            </View>

            {/* Account Section */}
            <SettingsGroup title="Account">
              <SettingsRow
                icon={<User size={IconSizes.sm} color={theme.brand} strokeWidth={2} />}
                iconBgColor={theme.brandBg}
                title="Edit Profile"
                subtitle="Update your display name"
                onPress={openEditProfile}
              />
              <SettingsRow
                icon={<ShieldCheck size={IconSizes.sm} color={theme.textSecondary} strokeWidth={2} />}
                iconBgColor={theme.surfaceMuted}
                title="Sign-in Method"
                value={signInMethod}
                showChevron={false}
                hideDivider
              />
            </SettingsGroup>

            {/* Application Section */}
            <SettingsGroup title="Application">
              <SettingsRow
                icon={<RefreshCw size={IconSizes.sm} color={theme.brand} strokeWidth={2} />}
                iconBgColor={theme.brandBg}
                title="Data Synchronization"
                subtitle="Manage offline changes"
                value={renderSyncBadge()}
                onPress={() => setActiveView('sync')}
              />
              <SettingsRow
                icon={<Info size={IconSizes.sm} color={theme.textSecondary} strokeWidth={2} />}
                iconBgColor={theme.surfaceMuted}
                title="About App"
                subtitle="Application information"
                value={`v${appVersion}`}
                onPress={() => setActiveView('about')}
                hideDivider
              />
            </SettingsGroup>

            {/* Session Section */}
            <SettingsGroup title="Session">
              <SettingsRow
                icon={<LogOut size={IconSizes.sm} color={theme.error} strokeWidth={2} />}
                iconBgColor={theme.errorBg}
                title="Sign Out"
                onPress={handleSignOutPress}
                isDestructive
                hideDivider
              />
            </SettingsGroup>

            {/* Version */}
            <Text variant="muted" className="text-muted text-center mt-xs">
              Version {appVersion}
            </Text>
          </>
        )}

        {activeView === 'edit' && (
          <View className="pt-xs pb-sm gap-md">
            <Text variant="small" className="text-foreground-secondary">
              This name will appear on your home page and profile.
            </Text>
            <TextField
              value={nameInput}
              onChangeText={setNameInput}
              placeholder="Full name"
              autoCapitalize="words"
              autoCorrect={false}
              autoFocus
              maxLength={60}
              editable={!isSavingName}
              onSubmitEditing={() => void handleSaveName()}
            />
            <View className="flex-row gap-sm mt-xs">
              <Button
                title="Cancel"
                variant="outline"
                onPress={handleBackToMenu}
                disabled={isSavingName}
                className="flex-1"
              />
              <Button
                title="Save"
                onPress={() => void handleSaveName()}
                loading={isSavingName}
                disabled={!nameInput.trim() || nameInput.trim() === displayName}
                className="flex-1"
              />
            </View>
          </View>
        )}

        {activeView === 'sync' && (
          <View className="pt-xs pb-md gap-md">
            <View className="bg-background rounded-lg border border-border p-md gap-smd">
              <View className="flex-row items-start gap-smd">
                {failedCount > 0 || syncStatus === 'auth_required' ? (
                  <AlertTriangle size={20} color={theme.warning} />
                ) : (
                  <CheckCircle2 size={20} color={theme.success} />
                )}
                <View className="flex-1 min-w-0">
                  <Text variant="large" className="text-heading">
                    {isOffline
                      ? 'Device is Offline'
                      : failedCount > 0
                        ? `${failedCount} change${failedCount === 1 ? '' : 's'} failed to sync`
                        : pendingCount > 0
                          ? `${pendingCount} pending change${pendingCount === 1 ? '' : 's'}`
                          : 'All Data Synchronized'}
                  </Text>
                  <Text variant="muted" className="text-foreground-secondary mt-0.5">
                    {isOffline
                      ? 'Changes are queued locally and will sync when online.'
                      : syncStatus === 'auth_required'
                        ? 'Please sign in again to resume synchronization.'
                        : 'Local offline queue is connected and ready.'}
                  </Text>
                </View>
              </View>

              <View className="flex-row justify-end">
                <AppButton
                  title={failedCount > 0 ? 'Retry Failed' : 'Sync Now'}
                  size="compact"
                  variant="primary"
                  loading={isSyncing}
                  disabled={isOffline || isSyncing}
                  onPress={() => {
                    void runManualSync(failedCount > 0 ? 'retry' : 'sync');
                  }}
                />
              </View>
            </View>

            {discardCandidate ? (
              <View className="bg-error-bg rounded-md border border-error p-md gap-xs">
                <Text variant="large" className="text-error">
                  Discard Unsynchronized Change?
                </Text>
                <Text variant="muted" className="text-foreground">
                  This will permanently remove the pending {discardCandidate.operation_type}{' '}
                  operation for {formatEntityModule(discardCandidate.entity_type)} from your offline
                  queue. It will not be saved to the server and cannot be undone.
                </Text>
                <View className="flex-row gap-sm mt-xs">
                  <AppButton
                    title="Cancel"
                    size="compact"
                    variant="outline"
                    disabled={isDiscarding}
                    onPress={() => setDiscardCandidate(null)}
                    className="flex-1"
                  />
                  <AppButton
                    title="Discard"
                    size="compact"
                    variant="destructive"
                    loading={isDiscarding}
                    disabled={isDiscarding}
                    onPress={() => void executeDiscard()}
                    className="flex-1"
                  />
                </View>
              </View>
            ) : null}

            {failedOperations.length > 0 ? (
              <View className="gap-sm">
                <Text variant="default" className="text-form-label text-foreground-secondary">
                  Failed Operations
                </Text>
                {failedOperations.map((op) => {
                  const isPermanent =
                    op.error_category === 'permanent' ||
                    (!op.error_category && isPermanentSyncError({ message: op.last_error }));
                  return (
                    <View
                      key={op.operation_id}
                      className="bg-surface rounded-md border border-border p-md gap-xs"
                    >
                      <View className="flex-row items-center justify-between gap-sm">
                        <Text variant="large" className="text-heading flex-1">
                          {formatEntityModule(op.entity_type)} • {op.operation_type.toUpperCase()}
                        </Text>
                        <View
                          className={cn(
                            'px-sm py-0.5 rounded-full',
                            isPermanent ? 'bg-error-bg' : 'bg-warning-bg'
                          )}
                        >
                          <Text
                            variant="muted"
                            className={cn(
                              'font-semibold',
                              isPermanent ? 'text-error' : 'text-warning'
                            )}
                          >
                            {isPermanent ? 'Action Needed' : 'Retryable'}
                          </Text>
                        </View>
                      </View>
                      <Text variant="muted" className="text-foreground-secondary">
                        {op.last_error || 'Synchronization failed.'}
                      </Text>
                      <View className="flex-row gap-sm mt-xs">
                        <AppButton
                          title="Retry"
                          size="compact"
                          variant="primary"
                          loading={isSyncing}
                          disabled={isOffline || isSyncing}
                          onPress={() => {
                            void runManualSync('retry');
                          }}
                          className="flex-1"
                        />
                        <AppButton
                          title="Discard"
                          size="compact"
                          variant="outline"
                          disabled={isSyncing || isDiscarding}
                          icon={<Trash2 size={14} color={theme.error} />}
                          onPress={() => setDiscardCandidate(op)}
                          textClassName="text-error"
                          className="flex-1"
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </View>
        )}

        {activeView === 'about' && (
          <View className="items-center py-md px-sm">
            <View className="w-18 h-18 rounded-lg bg-surface items-center justify-center border-medium border-border-subtle mb-md shadow-md">
              <BrandMark size={72} showName={false} />
            </View>
            <Text variant="h2" className="text-heading mb-xs">
              GRN
            </Text>
            <Text variant="default" className="text-foreground-secondary text-center mb-md">
              Construction management made simple.
            </Text>
            <View className="bg-surface-muted px-md py-xs rounded-md mb-lg">
              <Text variant="muted" className="font-semibold text-foreground-secondary">
                Version {appVersion}
              </Text>
            </View>
            <Text variant="small" className="text-foreground-secondary text-center mb-lg">
              Record site materials, daily attendance, expenses and site accounts. Open a site to
              view its daily summary and budget.
            </Text>
            <Text variant="muted" className="text-center text-muted leading-5">
              © {new Date().getFullYear()} GRN Constructions Pvt. Ltd.{'\n'}
              All rights reserved.
            </Text>
          </View>
        )}
      </ScrollView>
    </BottomSheetModal>
  );
}
