import React, { useMemo } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useSites } from '@/hooks/useSites';
import { MaterialForm } from '@/components/forms/MaterialForm';
import { FormScreen } from '@/components/ui/FormScreen';
import { MaterialFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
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
      <FormScreen title="Add Material" subtitle="Choose a site and enter the material quantity." showBack fallback="/(app)/materials">
        <MaterialFormSkeleton />
      </FormScreen>
    );
  }

  return (
    <MaterialForm
      mode="create"
      initialData={initialData}
    />
  );
}
