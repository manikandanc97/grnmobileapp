import { sanitizeIncomingDeepLinkPath } from '@/lib/deepLinkGuard';

export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}): string {
  const sanitized = sanitizeIncomingDeepLinkPath(path);
  const [basePath, queryString = ''] = sanitized.split('?');
  if (basePath === '/sites/add' || basePath === '/(app)/sites/add') {
    return '/(app)/(tabs)/sites?openSiteModal=create';
  }
  if (basePath === '/sites/edit' || basePath === '/(app)/sites/edit') {
    const idPair = queryString
      .split('&')
      .find((pair) => pair.startsWith('id='));
    const siteId = idPair ? idPair.slice(3) : '';
    return siteId
      ? `/(app)/(tabs)/sites?openSiteModal=edit&siteId=${siteId}`
      : '/(app)/(tabs)/sites';
  }
  if (
    sanitized === '/search' ||
    sanitized === '/(app)/search' ||
    sanitized === '/(app)/(tabs)/search'
  ) {
    return '/reports';
  }
  return sanitized;
}
