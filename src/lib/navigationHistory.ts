import type { router as expoRouter } from 'expo-router';

type AppRouter = typeof expoRouter;

const MAX_HISTORY = 30;
const historyStack: string[] = [];

const AUTH_PREFIXES = ['/(auth)', '/verify-otp'];

export function normalizeAppPath(path: string): string {
  if (!path) return '';
  const trimmed = path.trim();
  if (!trimmed) return '';

  if (AUTH_PREFIXES.some((prefix) => trimmed === prefix || trimmed.startsWith(`${prefix}/`))) {
    return '';
  }

  const withoutTrailing = trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed;

  if (
    withoutTrailing === '/' ||
    withoutTrailing === '/index' ||
    withoutTrailing === '/(app)' ||
    withoutTrailing === '/(app)/index'
  ) {
    return '/(app)';
  }

  if (withoutTrailing === '/more/settings' || withoutTrailing === '/(app)/more/settings') {
    return '/(app)/settings';
  }

  if (withoutTrailing === '/more/reports' || withoutTrailing === '/(app)/more/reports') {
    return '/(app)/reports';
  }

  if (withoutTrailing.startsWith('/(app)/')) {
    return withoutTrailing;
  }

  if (withoutTrailing.startsWith('/')) {
    return `/(app)${withoutTrailing}`;
  }

  return `/(app)/${withoutTrailing}`;
}

function getTabGroup(normalizedPath: string): string {
  const rest = normalizedPath.replace(/^\/\(app\)\/?/, '');
  if (!rest) return 'index';
  return rest.split('/')[0];
}

export function recordRouteVisit(pathname: string): void {
  const normalized = normalizeAppPath(pathname);
  if (!normalized) return;

  const top = historyStack[historyStack.length - 1];
  if (top === normalized) return;

  // If navigating back to the immediate previous route (e.g., via router.back() or tab back),
  // pop the top entry instead of appending a duplicate cycle.
  if (historyStack.length >= 2 && historyStack[historyStack.length - 2] === normalized) {
    historyStack.pop();
    return;
  }

  historyStack.push(normalized);
  if (historyStack.length > MAX_HISTORY) {
    historyStack.shift();
  }
}

export function popPreviousRoute(currentPathname: string, fallback = '/(app)'): string {
  const normalizedCurrent = normalizeAppPath(currentPathname);
  const normalizedFallback = normalizeAppPath(fallback) || '/(app)';

  while (historyStack.length > 0 && historyStack[historyStack.length - 1] === normalizedCurrent) {
    historyStack.pop();
  }

  return historyStack[historyStack.length - 1] || normalizedFallback;
}

export function clearNavigationHistory(): void {
  historyStack.length = 0;
}

export function getNavigationHistorySnapshot(): string[] {
  return [...historyStack];
}

export function navigateBack(
  router: AppRouter,
  currentPathname: string,
  fallback = '/(app)',
): void {
  const normalizedCurrent = normalizeAppPath(currentPathname);
  const previous = popPreviousRoute(normalizedCurrent || currentPathname, fallback);
  const sameGroup =
    Boolean(normalizedCurrent) &&
    getTabGroup(normalizedCurrent) === getTabGroup(previous) &&
    normalizedCurrent !== previous;

  if (sameGroup && router.canGoBack()) {
    router.back();
    return;
  }

  if (typeof router.canDismiss === 'function' && router.canDismiss()) {
    router.dismissAll();
  }

  if (typeof router.navigate === 'function') {
    router.navigate(previous as never);
    return;
  }

  router.replace(previous as never);
}
