import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { SitePaymentForm } from '@/components/forms/SitePaymentForm';
import { resolveSitePaymentKind } from '@/lib/sitePaymentForm';

export default function SitePaymentScreen() {
  const { id, siteId, siteName, kind } = useLocalSearchParams<{
    id?: string;
    siteId?: string;
    siteName?: string;
    kind?: string;
  }>();

  return (
    <SitePaymentForm
      mode={id ? 'edit' : 'create'}
      entryKind={resolveSitePaymentKind(kind)}
      entryId={id}
      siteId={siteId}
      siteName={siteName}
    />
  );
}
