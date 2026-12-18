import type React from 'react';

let cachedPdfComponent: React.ComponentType<Record<string, unknown>> | null | undefined;

export function getNativePdfComponent(): React.ComponentType<Record<string, unknown>> | null {
  if (cachedPdfComponent !== undefined) return cachedPdfComponent;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-pdf');
    cachedPdfComponent = mod?.default ?? mod ?? null;
  } catch {
    cachedPdfComponent = null;
  }
  return cachedPdfComponent ?? null;
}
