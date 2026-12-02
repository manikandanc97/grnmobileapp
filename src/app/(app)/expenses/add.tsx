import React, { lazy, Suspense, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { useLocalSearchParams } from 'expo-router';
import { useSites } from '@/hooks/useSites';

const ExpenseForm = lazy(() => import('@/components/forms/ExpenseForm').then(m => ({ default: m.ExpenseForm })));

export default function AddExpenseScreen() {
  const { siteId, date } = useLocalSearchParams<{ siteId?: string; date?: string }>();
  const { sites } = useSites();

  const resolvedSiteId = useMemo(() => {
    if (siteId) return siteId;
    const active = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return active?.id || sites[0]?.id || '';
  }, [siteId, sites]);

  if (!resolvedSiteId) {
    return (
      <View style={styles.loader}>
        <LoadingSkeleton type="card" height={300} />
      </View>
    );
  }

  return (
    <Suspense fallback={<View style={styles.loader}><LoadingSkeleton type="card" height={300} /></View>}>
      <ExpenseForm
        mode="create"
        initialData={{
          site_id: resolvedSiteId,
          ...(date ? { expense_date: date } : {}),
        }}
      />
    </Suspense>
  );
}

const styles = StyleSheet.create({
  loader: { flex: 1, padding: 24, paddingTop: 100 },
});
