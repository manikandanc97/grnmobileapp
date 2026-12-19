import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * Compatibility redirect for legacy `/(app)/labor` deep links and notifications.
 * Routes all attendance entry through the canonical Site Details -> Labour tab.
 */
export default function LegacyLaborRedirectScreen() {
  const { siteId, date, from } = useLocalSearchParams<{
    siteId?: string;
    date?: string;
    from?: string;
  }>();

  const normalizedSiteId = typeof siteId === 'string' ? siteId.trim() : '';
  if (!normalizedSiteId) {
    return <Redirect href="/(app)/(tabs)/sites" />;
  }

  return (
    <Redirect
      href={{
        pathname: '/(app)/sites/[id]',
        params: {
          id: normalizedSiteId,
          tab: 'labor',
          ...(date ? { date } : {}),
          ...(from ? { from } : {}),
        },
      }}
    />
  );
}
