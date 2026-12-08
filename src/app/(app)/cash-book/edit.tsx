import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CashTransactionForm } from '@/components/forms/CashTransactionForm';

export default function EditCashTransactionScreen() {
  const { id, siteId } = useLocalSearchParams<{ id: string; siteId?: string }>();
  return <CashTransactionForm mode="edit" transactionId={id} siteId={siteId} />;
}
