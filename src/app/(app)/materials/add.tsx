import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { useLocalSearchParams } from 'expo-router';
import { useSites } from '@/hooks/useSites';
import { MaterialForm } from '@/components/forms/MaterialForm';
import { parseSafeDate } from '@/lib/dateUtils';

export default function AddMaterialScreen() {
  const { siteId, date } = useLocalSearchParams<{ siteId?: string; date?: string }>();
  const { sites, loading: sitesLoading } = useSites();

  const resolvedSiteId = useMemo(() => {
    if (siteId) return siteId;
    const active = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return active?.id || sites.find((s) => s.status !== 'Completed')?.id || '';
  }, [siteId, sites]);

  const initialPurchaseDate = useMemo(() => {
    if (!date) return undefined;
    return parseSafeDate(date) ?? undefined;
  }, [date]);

  const initialData = useMemo(
    () => ({
      site_id: resolvedSiteId,
      ...(initialPurchaseDate ? { purchaseDate: initialPurchaseDate } : {}),
    }),
    [resolvedSiteId, initialPurchaseDate]
  );

  if (!resolvedSiteId && sitesLoading) {
    return (
      <View style={styles.loader}>
        <LoadingSkeleton type="card" height={300} />
      </View>
    );
  }

  return (
    <MaterialForm
      mode="create"
      initialData={initialData}
    />
  );
}

const styles = StyleSheet.create({
  loader: { flex: 1, padding: 24, paddingTop: 100 },
});
