import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ExpenseForm } from '@/components/forms/ExpenseForm';

export default function EditExpenseScreen() {
  const { id, lockSite } = useLocalSearchParams<{ id: string; lockSite?: string }>();
  return <ExpenseForm mode="edit" expenseId={id} lockSite={lockSite === '1'} />;
}
