import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { MaterialForm } from '@/components/forms/MaterialForm';

export default function EditMaterialScreen() {
  const { id, lockSite } = useLocalSearchParams<{ id: string; lockSite?: string }>();
  return <MaterialForm mode="edit" materialId={id} lockSite={lockSite === '1'} />;
}
