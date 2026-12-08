import React, { createContext, useContext, useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { AccountBottomSheet } from '@/components/account/AccountBottomSheet';
import { SignOutConfirmDialog } from '@/components/auth/SignOutConfirmDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { useAuth } from '@/providers/AuthProvider';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { getUserDisplayProfile } from '@/lib/accountIdentity';
import { toast } from '@/lib/toast';
import { resetExitAttempt } from '@/lib/doubleBackExit';

interface AccountSheetContextValue {
  isOpen: boolean;
  openAccountSheet: () => void;
  closeAccountSheet: () => void;
}

const AccountSheetContext = createContext<AccountSheetContextValue>({
  isOpen: false,
  openAccountSheet: () => {},
  closeAccountSheet: () => {},
});

export function useAccountSheet() {
  return useContext(AccountSheetContext);
}

export function AccountSheetProvider({ children }: { children: React.ReactNode }) {
  const { session, signOut } = useAuth();
  const currentUserId = session?.user?.id ?? null;
  const { pendingCount, failedCount } = useOfflineSync();
  const [prevUserId, setPrevUserId] = useState<string | null>(currentUserId);
  const [isOpen, setIsOpen] = useState(false);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [securityDialog, setSecurityDialog] = useState<{ title: string; message: string } | null>(null);
  const signingOutRef = useRef(false);
  const mountedRef = useRef(true);

  if (prevUserId !== currentUserId) {
    setPrevUserId(currentUserId);
    setIsOpen(false);
    setShowSignOutConfirm(false);
    setSecurityDialog(null);
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    resetExitAttempt({ dismissToast: true });
  }, [isOpen, showSignOutConfirm, securityDialog]);

  const openAccountSheet = useCallback(() => {
    setIsOpen(true);
  }, []);

  const closeAccountSheet = useCallback(() => {
    setIsOpen(false);
  }, []);

  const requestSignOut = useCallback(() => {
    setShowSignOutConfirm(true);
  }, []);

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

  const { displayName, email } = getUserDisplayProfile(session?.user);
  const pendingOfflineCount = pendingCount + failedCount;

  const contextValue = useMemo(
    () => ({ isOpen, openAccountSheet, closeAccountSheet }),
    [isOpen, openAccountSheet, closeAccountSheet],
  );

  return (
    <AccountSheetContext.Provider value={contextValue}>
      {children}
      {isOpen && (
        <AccountBottomSheet
          visible={isOpen}
          onClose={closeAccountSheet}
          onRequestSignOut={requestSignOut}
          onSecurityDialog={setSecurityDialog}
        />
      )}
      <SignOutConfirmDialog
        visible={showSignOutConfirm}
        userName={displayName}
        userEmail={email}
        pendingOfflineCount={pendingOfflineCount}
        loading={isSigningOut}
        onConfirm={handleConfirmSignOut}
        onCancel={() => {
          if (!isSigningOut) setShowSignOutConfirm(false);
        }}
      />
      <ErrorDialog
        visible={Boolean(securityDialog)}
        title={securityDialog?.title || 'Authentication Required'}
        message={securityDialog?.message || ''}
        closeText="OK"
        onClose={() => setSecurityDialog(null)}
      />
    </AccountSheetContext.Provider>
  );
}
