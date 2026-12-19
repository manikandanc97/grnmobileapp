import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/providers/AuthProvider';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { supabase } from '@/lib/supabase';
import { getUserDisplayProfile } from '@/lib/accountIdentity';
import { appDialog } from '@/lib/appDialog';
import { resetExitAttempt } from '@/lib/doubleBackExit';
import { normalizeCollapsedText } from '@/lib/formDirtyState';
import { createMutationAttemptId, toast } from '@/lib/toast';
import type { QueuedOperation } from '@/services/offlineQueue';

export type ProfileView = 'menu' | 'edit' | 'sync' | 'about';

export function useProfileScreen() {
  const { session, signOut } = useAuth();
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

  const [activeView, setActiveView] = useState<ProfileView>('menu');
  const [nameInput, setNameInput] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);
  const [discardCandidate, setDiscardCandidate] = useState<QueuedOperation | null>(null);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const mountedRef = useRef(true);
  const savingNameRef = useRef(false);
  const manualSyncRef = useRef(false);
  const signingOutRef = useRef(false);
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

  useEffect(() => {
    resetExitAttempt({ dismissToast: true });
  }, [activeView, showSignOutConfirm]);

  useFocusEffect(
    useCallback(() => {
      return () => {
        setActiveView('menu');
        setDiscardCandidate(null);
      };
    }, []),
  );

  const user = session?.user;
  const { displayName, configuredDisplayName, email, initials, avatarUrl } = getUserDisplayProfile(user);
  const rawProvider = user?.app_metadata?.provider || 'email';
  const signInMethod =
    rawProvider === 'google' ? 'Google' : rawProvider === 'email' ? 'Email' : rawProvider;
  const pendingOfflineCount = pendingCount + failedCount;

  const handleBackToMenu = useCallback(() => {
    if (isSavingName || isDiscarding) return;
    if (activeView === 'edit' && normalizeCollapsedText(nameInput) !== normalizeCollapsedText(displayName)) {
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
    const fullName = normalizeCollapsedText(nameInput);
    if (!fullName) {
      toast.error('Name required', 'Enter your full name to continue.', undefined, 'profile-name-required');
      return;
    }
    if (fullName === normalizeCollapsedText(displayName)) return;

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
  }, [displayName, isSavingName, nameInput]);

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

  const handleConfirmSignOut = useCallback(async () => {
    if (signingOutRef.current || isSigningOut) return;
    signingOutRef.current = true;
    setIsSigningOut(true);
    try {
      await signOut();
      if (mountedRef.current) setShowSignOutConfirm(false);
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Sign Out Failed',
          err instanceof Error ? err.message : 'Unable to sign out.',
          undefined,
          'account-signout-err',
        );
      }
    } finally {
      signingOutRef.current = false;
      if (mountedRef.current) setIsSigningOut(false);
    }
  }, [isSigningOut, signOut]);

  return {
    activeView,
    setActiveView,
    isOffline,
    hydrated,
    isSyncing,
    pendingCount,
    failedCount,
    syncStatus,
    failedOperations,
    displayName,
    configuredDisplayName,
    email,
    initials,
    avatarUrl,
    signInMethod,
    pendingOfflineCount,
    nameInput,
    setNameInput,
    isSavingName,
    discardCandidate,
    setDiscardCandidate,
    isDiscarding,
    showSignOutConfirm,
    setShowSignOutConfirm,
    isSigningOut,
    handleBackToMenu,
    openEditProfile,
    handleSaveName,
    runManualSync,
    executeDiscard,
    handleConfirmSignOut,
  };
}
