import type { router as expoRouter } from 'expo-router';
type AppRouter = typeof expoRouter;

const MAX_HISTORY = 30;
const historyStack: string[] = [];

function normalizePath(path: string): string {
  if (!path || path === '/' || path === '/index') return '/(app)';
  return path;
}

export function recordRouteVisit(pathname: string): void {
  const normalized = normalizePath(pathname);
  const top = historyStack[historyStack.length - 1];
  if (top === normalized) return;
  historyStack.push(normalized);
  if (historyStack.length > MAX_HISTORY) {
    historyStack.shift();
  }
}

export function popPreviousRoute(currentPathname: string): string {
  const normalizedCurrent = normalizePath(currentPathname);
  if (historyStack.length > 0 && historyStack[historyStack.length - 1] === normalizedCurrent) {
    historyStack.pop();
  }
  while (historyStack.length > 0 && historyStack[historyStack.length - 1] === normalizedCurrent) {
    historyStack.pop();
  }
  return historyStack[historyStack.length - 1] || '/(app)';
}

export function navigateBack(router: AppRouter, currentPathname: string): void {
  const previous = popPreviousRoute(currentPathname);
  const isNestedMoreRoute =
    currentPathname.startsWith('/more/') && previous !== '/more';
  if (!isNestedMoreRoute && router.canGoBack()) {
    router.back();
    return;
  }
  router.replace(previous as never);
}
