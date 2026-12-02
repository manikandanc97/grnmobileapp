import React, { lazy, Suspense, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { useLocalSearchParams } from 'expo-router';
import { useSites } from '@/hooks/useSites';

const MaterialForm = lazy(() => import('@/components/forms/MaterialForm').then(m => ({ default: m.MaterialForm })));

export default function AddMaterialScreen() {
  const { siteId, date } = useLocalSearchParams<{ siteId?: string; date?: string }>();
  const { sites } = useSites();

  const resolvedSiteId = useMemo(() => {
    if (siteId) return siteId;
    const active = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return active?.id || sites[0]?.id || '';
  }, [siteId, sites]);

  const initialPurchaseDate = useMemo(() => {
    if (!date) return undefined;
    const parsed = new Date(date);
    return isNaN(parsed.getTime()) ? undefined : parsed;
  }, [date]);

  if (!resolvedSiteId) {
    return (
      <View style={styles.loader}>
        <LoadingSkeleton type="card" height={300} />
      </View>
    );
  }

  return (
    <Suspense fallback={<View style={styles.loader}><LoadingSkeleton type="card" height={300} /></View>}>
      <MaterialForm
        mode="create"
        initialData={{
          site_id: resolvedSiteId,
          ...(initialPurchaseDate ? { purchaseDate: initialPurchaseDate } : {}),
        }}
      />
    </Suspense>
  );
}

const styles = StyleSheet.create({
  loader: { flex: 1, padding: 24, paddingTop: 100 },
});
