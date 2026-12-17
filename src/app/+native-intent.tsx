import { sanitizeIncomingDeepLinkPath } from '@/lib/deepLinkGuard';

export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}): string {
  const sanitized = sanitizeIncomingDeepLinkPath(path);
  if (
    sanitized === '/search' ||
    sanitized === '/(app)/search' ||
    sanitized === '/(app)/(tabs)/search'
  ) {
    return '/reports';
  }
  return sanitized;
}
