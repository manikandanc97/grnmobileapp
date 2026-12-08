import React, { ReactNode } from 'react';
import { ToastBanner } from '@/components/ui/ToastBanner';

export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <ToastBanner />
    </>
  );
}
