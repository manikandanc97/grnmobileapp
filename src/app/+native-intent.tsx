import { sanitizeIncomingDeepLinkPath } from '@/lib/deepLinkGuard';

export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}): string {
  return sanitizeIncomingDeepLinkPath(path);
}
