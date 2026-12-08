import React, { useMemo } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useSites } from '@/hooks/useSites';
import { ExpenseForm } from '@/components/forms/ExpenseForm';
import { FormScreen } from '@/components/ui/FormScreen';
import { ExpenseFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';

export default function AddExpenseScreen() {
  const { siteId, date } = useLocalSearchParams<{ siteId?: string; date?: string }>();
  const { sites, loading: sitesLoading } = useSites();

  const resolvedSiteId = useMemo(() => {
    if (siteId) return siteId;
    const active = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return active?.id || sites.find((s) => s.status !== 'Completed')?.id || '';
  }, [siteId, sites]);

  const initialData = useMemo(
    () => ({
      site_id: resolvedSiteId,
      ...(date ? { expense_date: date } : {}),
    }),
    [resolvedSiteId, date],
  );

  if (!resolvedSiteId && sitesLoading) {
    return (
      <FormScreen title="Add Expense" subtitle="Choose a site and record what you spent." showBack fallback="/(app)/expenses">
        <ExpenseFormSkeleton />
      </FormScreen>
    );
  }

  return <ExpenseForm mode="create" initialData={initialData} />;
}
