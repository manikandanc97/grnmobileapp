import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CashTransactionForm } from '@/components/forms/CashTransactionForm';

export default function AddCashTransactionScreen() {
  const { siteId, siteName } = useLocalSearchParams<{ siteId: string; siteName?: string }>();
  return <CashTransactionForm mode="create" siteId={siteId} siteName={siteName} />;
}
