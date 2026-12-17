import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { SmartSearchView } from '@/components/search/SmartSearchView';

export default function ReportsScreen() {
  const params = useLocalSearchParams<{ siteId?: string }>();
  return <SmartSearchView siteId={params.siteId} showBack={Boolean(params.siteId)} />;
}
