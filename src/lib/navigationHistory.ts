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
  dispatch?: (action: { type: string; payload?: Record<string, unknown> }) => void;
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

function getAllowedParamsForRoute(normalizedPath: string): readonly string[] | null {
  if (normalizedPath === '/(app)') return [];
  if (normalizedPath === '/(app)/sites') return ['filter'];
  if (normalizedPath === '/(app)/sites/add') return [];
  if (normalizedPath === '/(app)/sites/edit') return ['id'];
  if (/^\/\(app\)\/sites\/[^/]+$/.test(normalizedPath)) return ['from'];

  if (normalizedPath === '/(app)/reports') return ['siteId'];
  if (normalizedPath === '/(app)/search') return [];
  if (normalizedPath === '/(app)/more' || normalizedPath.startsWith('/(app)/more/')) return [];

  if (normalizedPath === '/(app)/materials') return ['siteId'];
  if (normalizedPath === '/(app)/materials/add') return ['siteId', 'date'];
  if (normalizedPath === '/(app)/materials/edit') return ['id', 'lockSite'];
  if (/^\/\(app\)\/materials\/[^/]+$/.test(normalizedPath)) return [];

  if (normalizedPath === '/(app)/expenses') return ['siteId', 'period', 'status'];
  if (normalizedPath === '/(app)/expenses/add') return ['siteId', 'date'];
  if (normalizedPath === '/(app)/expenses/edit') return ['id', 'lockSite'];
  if (/^\/\(app\)\/expenses\/[^/]+$/.test(normalizedPath)) return [];

  if (normalizedPath === '/(app)/cash-book') return ['siteId', 'siteName'];
  if (normalizedPath === '/(app)/cash-book/add') return ['id', 'siteId', 'siteName'];
  if (normalizedPath === '/(app)/cash-book/edit') return ['id', 'siteId'];

  if (normalizedPath === '/(app)/labor' || normalizedPath === '/(app)/labor/weekly') {
    return ['siteId', 'date'];
  }

  return null;
}

function sanitizeParamsForRoute(
  normalizedPath: string,
  raw?: Record<string, unknown>,
): RouteParams | undefined {
  const cleaned = sanitizeParams(raw);
  if (!cleaned) return undefined;

  const allowedKeys = getAllowedParamsForRoute(normalizedPath);
  if (allowedKeys === null) return cleaned;
  if (allowedKeys.length === 0) return undefined;

  const scoped: RouteParams = {};
  for (const key of allowedKeys) {
    if (cleaned[key] !== undefined) {
      scoped[key] = cleaned[key];
    }
  }
  return Object.keys(scoped).length > 0 ? scoped : undefined;
}

function serializeTargetKey(target: RouteTarget): string {
  if (typeof target === 'string') {
    return normalizeAppPath(target) || target.trim();
  }
  let normalized = normalizeAppPath(target.pathname) || target.pathname.trim();
  const params = sanitizeParams(target.params);
  if (params?.id && normalized.includes('[id]')) {
    normalized = normalized.replace('[id]', params.id);
  }
  const scopedParams = sanitizeParamsForRoute(normalized, params);
  if (!scopedParams) return normalized;
  const sortedKeys = Object.keys(scopedParams).sort();
  const qs = sortedKeys.map((k) => `${k}=${scopedParams[k]}`).join('&');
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

  const params = sanitizeParamsForRoute(normalized, rawParams);

  // Home is the authoritative authenticated root; never retain stale history behind it.
  if (normalized === '/(app)') {
    historyStack.length = 0;
    historyStack.push({ path: '/(app)' });
    return;
  }

  const top = historyStack[historyStack.length - 1];
  if (top && top.path === normalized) {
    top.params = params;
    return;
  }

  // If navigating back to the immediate previous route (e.g., via router.back() or tab back),
  // pop the top entry instead of appending a duplicate cycle.
  if (historyStack.length >= 2 && historyStack[historyStack.length - 2].path === normalized) {
    historyStack.pop();
    if (params !== undefined && historyStack[historyStack.length - 1]) {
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

export function resetTabGroupHistory(group: string): void {
  if (!group) return;
  const rootPath = group === 'index' ? '/(app)' : `/(app)/${group}`;
  for (let i = historyStack.length - 1; i >= 0; i--) {
    const entry = historyStack[i];
    if (getTabGroup(entry.path) === group && entry.path !== rootPath) {
      historyStack.splice(i, 1);
    }
  }
  resetNavigationGuard();
}

export interface TabPressEventLike {
  preventDefault: () => void;
}

export interface TabNavigationLike {
  getState?: () =>
    | {
        index?: number;
        routes?: {
          name: string;
          state?: {
            key?: string;
            index?: number;
            routes?: { name: string; params?: Record<string, unknown> }[];
          };
        }[];
      }
    | undefined;
  dispatch?: (action: { type: string; target?: string; payload?: Record<string, unknown> }) => void;
  navigate?: (name: string, params?: Record<string, unknown>) => void;
}

export interface StackTabRootOptions {
  clearParams?: Record<string, unknown>;
}

/**
 * Centralized bottom-tab root-selection policy for stack-backed tabs (e.g. Sites, More).
 * Ensures tapping the tab always lands on `<tabName>/index` with any nested stack
 * (even at index 0 when opened directly from another tab) and stale params cleared.
 */
export function handleStackTabPress(
  tabName: 'sites' | 'more',
  e: TabPressEventLike,
  navigation: TabNavigationLike,
  currentPathname = '',
  options?: StackTabRootOptions,
): boolean {
  const state = navigation.getState?.();
  const activeTabName =
    typeof state?.index === 'number' ? state.routes?.[state.index]?.name : undefined;
  const targetRoute = state?.routes?.find((r) => r.name === tabName);
  const nestedState = targetRoute?.state;
  const nestedRoutes = nestedState?.routes;
  const nestedIndex = typeof nestedState?.index === 'number' ? nestedState.index : 0;
  const activeNestedRoute = nestedRoutes?.[nestedIndex];

  const isNestedByIndex = Boolean(
    nestedState && typeof nestedState.index === 'number' && nestedState.index > 0,
  );
  const isNestedByRouteName = Boolean(activeNestedRoute && activeNestedRoute.name !== 'index');
  const normalizedPath = normalizeAppPath(currentPathname);
  const isNestedByPathname = Boolean(
    normalizedPath && normalizedPath.startsWith(`/(app)/${tabName}/`),
  );

  const clearParams = options?.clearParams;
  const indexRoute = nestedRoutes?.find((r) => r.name === 'index') ?? nestedRoutes?.[0];
  const hasStaleParams = Boolean(
    clearParams &&
      indexRoute?.params &&
      Object.keys(clearParams).some(
        (key) => key in indexRoute.params! && indexRoute.params![key] !== undefined,
      ),
  );

  if (!isNestedByIndex && !isNestedByRouteName && !isNestedByPathname && !hasStaleParams) {
    return false;
  }

  e.preventDefault();
  resetTabGroupHistory(tabName);

  const rootRoute: { name: string; params?: Record<string, unknown> } = clearParams
    ? { name: 'index', params: clearParams }
    : { name: 'index' };

  if (nestedState?.key && navigation.dispatch) {
    navigation.dispatch({
      type: 'RESET',
      target: nestedState.key,
      payload: {
        index: 0,
        routes: [rootRoute],
      },
    });
    if (activeTabName !== tabName) {
      navigation.dispatch({
        type: 'JUMP_TO',
        payload: { name: tabName },
      });
    }
    return true;
  }

  navigation.navigate?.(
    tabName,
    clearParams ? { screen: 'index', params: clearParams } : { screen: 'index' },
  );
  return true;
}

/**
 * Ensures tapping the Sites bottom tab always lands on the Sites list (`sites/index`)
 * with any nested site detail/form stack and stale `filter` params cleared.
 */
export function handleSitesTabPress(
  e: TabPressEventLike,
  navigation: TabNavigationLike,
  currentPathname = '',
): boolean {
  return handleStackTabPress('sites', e, navigation, currentPathname, {
    clearParams: { filter: undefined },
  });
}

/**
 * Ensures tapping the More bottom tab always lands on the More main menu (`more/index`)
 * with any nested profile/about/notifications stack cleared.
 */
export function handleMoreTabPress(
  e: TabPressEventLike,
  navigation: TabNavigationLike,
  currentPathname = '',
): boolean {
  return handleStackTabPress('more', e, navigation, currentPathname);
}

/**
 * Ensures tapping the Home bottom tab resets history to the Dashboard root.
 */
export function handleHomeTabPress(): void {
  resetToHomeRoot();
}

/**
 * Ensures tapping the Reports bottom tab opens the Reports root without stale siteId params.
 */
export function handleReportsTabPress(
  navigation: { setParams?: (params: Record<string, unknown>) => void } & TabNavigationLike,
): void {
  resetTabGroupHistory('reports');
  navigation.setParams?.({ siteId: undefined });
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
  // pop only the leaving screen if an earlier screen in this tab group remains in history
  // (e.g. Site A -> Reports -> Site B -> Back), otherwise reset the stack to its root.
  const currentGroup = normalizedCurrent ? getTabGroup(normalizedCurrent) : '';
  const currentGroupRoot = currentGroup && currentGroup !== 'index' ? `/(app)/${currentGroup}` : '/(app)';
  const hasRemainingNestedInCurrentGroup =
    Boolean(currentGroup && currentGroup !== 'index') &&
    historyStack.some(
      (entry) => getTabGroup(entry.path) === currentGroup && entry.path !== currentGroupRoot,
    );

  if (!sameGroup && currentNavigation?.dispatch) {
    const state = currentNavigation.getState?.();
    if (state?.type === 'stack' && typeof state.index === 'number' && state.index > 0) {
      try {
        if (hasRemainingNestedInCurrentGroup) {
          currentNavigation.dispatch({ type: 'POP', payload: { count: 1 } });
        } else {
          currentNavigation.dispatch({ type: 'POP_TO_TOP' });
        }
      } catch {
        // Ignore if navigator does not support POP / POP_TO_TOP
      }
    }
  }

  if (!hasRemainingNestedInCurrentGroup && typeof router.canDismiss === 'function' && router.canDismiss()) {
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
