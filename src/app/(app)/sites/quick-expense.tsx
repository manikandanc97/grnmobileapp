import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { QuickExpenseForm } from '@/components/forms/QuickExpenseForm';

export default function QuickExpenseScreen() {
  const { id, siteId, siteName } = useLocalSearchParams<{
    id?: string;
    siteId?: string;
    siteName?: string;
  }>();

  return (
    <QuickExpenseForm
      mode={id ? 'edit' : 'create'}
      entryId={id}
      siteId={siteId}
      siteName={siteName}
    />
  );
}
