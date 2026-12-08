import { useEffect } from 'react';
import { Redirect } from 'expo-router';
import { useAccountSheet } from '@/providers/AccountSheetProvider';

/**
 * Legacy compatibility route: account preferences and App Lock now live in My Account.
 */
export default function LegacySettingsRedirect() {
  const { openAccountSheet } = useAccountSheet();

  useEffect(() => {
    openAccountSheet();
  }, [openAccountSheet]);

  return <Redirect href="/(app)" />;
}
