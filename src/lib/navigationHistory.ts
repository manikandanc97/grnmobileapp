import type { router as expoRouter } from 'expo-router';

type AppRouter = typeof expoRouter;

export type RouteParams = Record<string, string>;

export interface RouteTargetObject {
  pathname: string;
  params?: Record<string, unknown>;
}

export type RouteTarget = string | RouteTargetObject;

interface HistoryEntry {
  path: string;
  params?: RouteParams;
}

export interface StackNavigationLike {
  dispatch?: (action: { type: string }) => void;
  getState?: () => { index?: number; type?: string } | undefined;
}

const MAX_HISTORY = 30;
const DUPLICATE_PUSH_WINDOW_MS = 500;
const historyStack: HistoryEntry[] = [];

let lastPushKey = '';
let lastPushTimestamp = 0;

const AUTH_PREFIXES = ['/(auth)', '/verify-otp'];

export function normalizeAppPath(path: string): string {
  if (!path) return '';
  const trimmed = path.trim();
  if (!trimmed) return '';

  if (AUTH_PREFIXES.some((prefix) => trimmed === prefix || trimmed.startsWith(`${prefix}/`))) {
    return '';
  }

  const withoutQuery = trimmed.split('?')[0] ?? trimmed;
  const withoutTrailing = withoutQuery.length > 1 ? withoutQuery.replace(/\/+$/, '') : withoutQuery;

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

function sanitizeParams(raw?: Record<string, unknown>): RouteParams | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const cleaned: RouteParams = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'params' || key === 'screen') continue;
    if (typeof value === 'string' && value.length > 0) {
      cleaned[key] = value;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      cleaned[key] = String(value);
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function serializeTargetKey(target: RouteTarget): string {
  if (typeof target === 'string') {
    return normalizeAppPath(target) || target.trim();
  }
  const normalized = normalizeAppPath(target.pathname) || target.pathname.trim();
  const params = sanitizeParams(target.params);
  if (!params) return normalized;
  const sortedKeys = Object.keys(params).sort();
  const qs = sortedKeys.map((k) => `${k}=${params[k]}`).join('&');
  return `${normalized}?${qs}`;
}

function getTabGroup(normalizedPath: string): string {
  const rest = normalizedPath.replace(/^\/\(app\)\/?/, '');
  if (!rest) return 'index';
  return rest.split('/')[0];
}

export function recordRouteVisit(pathname: string, rawParams?: Record<string, unknown>): void {
  const normalized = normalizeAppPath(pathname);
  if (!normalized) return;

  const params = sanitizeParams(rawParams);

  // Home is the authoritative authenticated root; never retain stale history behind it.
  if (normalized === '/(app)') {
    historyStack.length = 0;
    historyStack.push({ path: '/(app)', params });
    return;
  }

  const top = historyStack[historyStack.length - 1];
  if (top && top.path === normalized) {
    if (params) {
      top.params = params;
    }
    return;
  }

  // If navigating back to the immediate previous route (e.g., via router.back() or tab back),
  // pop the top entry instead of appending a duplicate cycle.
  if (historyStack.length >= 2 && historyStack[historyStack.length - 2].path === normalized) {
    historyStack.pop();
    if (params && historyStack[historyStack.length - 1]) {
      historyStack[historyStack.length - 1].params = params;
    }
    return;
  }

  historyStack.push({ path: normalized, params });
  if (historyStack.length > MAX_HISTORY) {
    historyStack.shift();
  }
}

export function popPreviousRouteEntry(currentPathname: string, fallback = '/(app)'): HistoryEntry {
  const normalizedCurrent = normalizeAppPath(currentPathname);
  const normalizedFallback = normalizeAppPath(fallback) || '/(app)';

  while (historyStack.length > 0 && historyStack[historyStack.length - 1].path === normalizedCurrent) {
    historyStack.pop();
  }

  return historyStack[historyStack.length - 1] || { path: normalizedFallback };
}

export function popPreviousRoute(currentPathname: string, fallback = '/(app)'): string {
  return popPreviousRouteEntry(currentPathname, fallback).path;
}

export function removeRouteFromHistory(pathname: string): void {
  const normalized = normalizeAppPath(pathname);
  if (!normalized) return;
  for (let i = historyStack.length - 1; i >= 0; i--) {
    if (historyStack[i].path === normalized) {
      historyStack.splice(i, 1);
    }
  }
}

export function clearNavigationHistory(): void {
  historyStack.length = 0;
  lastPushKey = '';
  lastPushTimestamp = 0;
}

export function resetToHomeRoot(): void {
  historyStack.length = 0;
  historyStack.push({ path: '/(app)' });
  lastPushKey = '';
  lastPushTimestamp = 0;
}

export function getNavigationHistorySnapshot(): string[] {
  return historyStack.map((entry) => entry.path);
}

export function resetNavigationGuard(): void {
  lastPushKey = '';
  lastPushTimestamp = 0;
}

export function safePush(router: AppRouter, target: RouteTarget): boolean {
  const key = serializeTargetKey(target);
  const now = Date.now();
  if (key && key === lastPushKey && now - lastPushTimestamp < DUPLICATE_PUSH_WINDOW_MS) {
    return false;
  }
  lastPushKey = key;
  lastPushTimestamp = now;
  router.push(target as never);
  return true;
}

export function safeNavigate(router: AppRouter, target: RouteTarget): void {
  const key = serializeTargetKey(target);
  const now = Date.now();
  if (key && key === lastPushKey && now - lastPushTimestamp < DUPLICATE_PUSH_WINDOW_MS) {
    return;
  }
  lastPushKey = key;
  lastPushTimestamp = now;
  if (typeof router.navigate === 'function') {
    router.navigate(target as never);
  } else {
    router.push(target as never);
  }
}

export function navigateBack(
  router: AppRouter,
  currentPathname: string,
  fallback = '/(app)',
  currentNavigation?: StackNavigationLike,
): void {
  const normalizedCurrent = normalizeAppPath(currentPathname);
  const previousEntry = popPreviousRouteEntry(normalizedCurrent || currentPathname, fallback);
  const previous = previousEntry.path;
  const sameGroup =
    Boolean(normalizedCurrent) &&
    getTabGroup(normalizedCurrent) === getTabGroup(previous) &&
    normalizedCurrent !== previous;

  if (sameGroup && router.canGoBack()) {
    router.back();
    return;
  }

  // If leaving a nested stack screen (e.g. sites/[id]) for another tab (e.g. Home),
  // reset the current stack to its root so revisiting that tab later shows its index screen.
  if (!sameGroup && currentNavigation?.dispatch) {
    const state = currentNavigation.getState?.();
    if (state?.type === 'stack' && typeof state.index === 'number' && state.index > 0) {
      try {
        currentNavigation.dispatch({ type: 'POP_TO_TOP' });
      } catch {
        // Ignore if navigator does not support POP_TO_TOP
      }
    }
  }

  if (typeof router.canDismiss === 'function' && router.canDismiss()) {
    router.dismissAll();
  }

  const destination: RouteTarget =
    previousEntry.params && Object.keys(previousEntry.params).length > 0
      ? { pathname: previous, params: previousEntry.params }
      : previous;

  if (typeof router.navigate === 'function') {
    router.navigate(destination as never);
    return;
  }

  router.replace(destination as never);
}

export function safeGoBack(
  router: AppRouter,
  currentPathname: string,
  fallback = '/(app)',
  currentNavigation?: StackNavigationLike,
): void {
  navigateBack(router, currentPathname, fallback, currentNavigation);
}
