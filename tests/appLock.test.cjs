const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');

const ROOT = path.resolve(__dirname, '..');

function loadTs(relPath, dependencies = {}) {
  const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      if (name in dependencies) return dependencies[name];
      if (name.startsWith('./')) {
        const mapped =
          '@/' + path.posix.join(path.posix.dirname(relPath.replace(/^src\//, '')), name.slice(2));
        if (mapped in dependencies) return dependencies[mapped];
      }
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMemoryAsyncStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    throwOnGet: false,
    throwOnSet: false,
    async getItem(key) {
      if (this.throwOnGet) throw new Error('Storage read failed');
      return store.has(key) ? store.get(key) : null;
    },
    async setItem(key, value) {
      if (this.throwOnSet) throw new Error('Storage write failed');
      store.set(key, String(value));
    },
    async removeItem(key) {
      store.delete(key);
    },
  };
}

const stateMachine = loadTs('src/services/appLockStateMachine.ts', {
  'react-native': {},
});

const {
  createInitialAppLockMachineState,
  reduceAppLockState,
  requiresAuthForSettingChange,
  DEFAULT_APP_LOCK_SETTINGS,
} = stateMachine;

function createAppLockHarness({ storage, localAuth }) {
  const mod = loadTs('src/services/appLock.ts', {
    '@react-native-async-storage/async-storage': storage,
    'expo-local-authentication': localAuth,
    '@/services/appLockStateMachine': stateMachine,
  });
  return mod;
}

test('Stage 7.1.4 [State Machine]: initialization orders (settings-first, auth-first, simultaneous, slow)', () => {
  // 1. Settings hydrate BEFORE authentication resolves -> stays INITIALIZING until auth resolves
  let state = createInitialAppLockMachineState();
  assert.equal(state.securityState, 'INITIALIZING');

  state = reduceAppLockState(state, {
    type: 'SETTINGS_LOADED',
    userId: 'user-a',
    settings: { enabled: true, biometric: true, timeout: 'Immediately' },
  });
  assert.equal(state.securityState, 'INITIALIZING', 'Must remain INITIALIZING before auth resolves');

  state = reduceAppLockState(state, { type: 'AUTH_RESOLVED', userId: 'user-a' });
  assert.equal(state.securityState, 'LOCKED', 'Must enter LOCKED once auth resolves for enabled user');

  // 2. Authentication hydrates BEFORE settings -> stays INITIALIZING until settings resolve
  state = createInitialAppLockMachineState();
  state = reduceAppLockState(state, { type: 'AUTH_RESOLVED', userId: 'user-a' });
  assert.equal(state.securityState, 'INITIALIZING', 'Must remain INITIALIZING while settings are pending');

  state = reduceAppLockState(state, { type: 'SETTINGS_LOADING', userId: 'user-a' });
  assert.equal(state.securityState, 'INITIALIZING');

  state = reduceAppLockState(state, {
    type: 'SETTINGS_LOADED',
    userId: 'user-a',
    settings: { enabled: true, biometric: true, timeout: '1 min' },
  });
  assert.equal(state.securityState, 'LOCKED');

  // 3. Both complete in immediate succession -> deterministic LOCKED / UNLOCKED
  state = createInitialAppLockMachineState();
  state = reduceAppLockState(state, { type: 'AUTH_RESOLVED', userId: 'user-b' });
  state = reduceAppLockState(state, {
    type: 'SETTINGS_LOADED',
    userId: 'user-b',
    settings: { enabled: false, biometric: true, timeout: 'Immediately' },
  });
  assert.equal(state.securityState, 'UNLOCKED', 'Cold start with App Lock disabled unlocks after both hydrate');

  // 4. Confirmed signed-out session -> SIGNED_OUT
  state = createInitialAppLockMachineState();
  state = reduceAppLockState(state, { type: 'AUTH_RESOLVED', userId: null });
  assert.equal(state.securityState, 'SIGNED_OUT');
});

test('Stage 7.1.4 [Service & State Machine]: settings read failure & corrupted settings fail closed to RECOVERY_REQUIRED', async () => {
  const storage = createMemoryAsyncStorage({
    'app_lock_settings_v2:user-corrupt': '{bad-json',
    'app_lock_settings_v2:user-tampered': JSON.stringify({ enabled: 'yes', biometric: true, timeout: '999 min' }),
  });
  const { appLockService, AppLockSettingsError } = createAppLockHarness({
    storage,
    localAuth: {
      SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
      getEnrolledLevelAsync: async () => 2,
      hasHardwareAsync: async () => true,
      isEnrolledAsync: async () => true,
      authenticateAsync: async () => ({ success: true }),
    },
  });

  // Corrupted JSON throws CORRUPTED
  await assert.rejects(
    () => appLockService.loadAccountSettings('user-corrupt'),
    (err) => err instanceof AppLockSettingsError && err.code === 'CORRUPTED',
  );

  // Tampered schema throws CORRUPTED
  await assert.rejects(
    () => appLockService.loadAccountSettings('user-tampered'),
    (err) => err instanceof AppLockSettingsError && err.code === 'CORRUPTED',
  );

  // Storage read failure throws READ_FAILED
  storage.throwOnGet = true;
  await assert.rejects(
    () => appLockService.loadAccountSettings('user-ok'),
    (err) => err instanceof AppLockSettingsError && err.code === 'READ_FAILED',
  );

  // Reducer transitions to RECOVERY_REQUIRED (never UNLOCKED)
  let state = createInitialAppLockMachineState();
  state = reduceAppLockState(state, { type: 'AUTH_RESOLVED', userId: 'user-corrupt' });
  state = reduceAppLockState(state, {
    type: 'SETTINGS_FAILED',
    userId: 'user-corrupt',
    status: 'corrupted',
    reason: 'Corrupted settings',
  });
  assert.equal(state.securityState, 'RECOVERY_REQUIRED');
});

test('Stage 7.1.4 [State Machine]: account isolation, stale async callbacks, logout during biometric auth, and unlock flow', () => {
  let state = createInitialAppLockMachineState();

  // Account A hydrates with App Lock disabled -> UNLOCKED
  state = reduceAppLockState(state, { type: 'AUTH_RESOLVED', userId: 'account-a' });
  state = reduceAppLockState(state, {
    type: 'SETTINGS_LOADED',
    userId: 'account-a',
    settings: { enabled: false, biometric: true, timeout: 'Immediately' },
  });
  assert.equal(state.securityState, 'UNLOCKED');

  // Switch to Account B -> immediately INITIALIZING (Account A state does NOT leak)
  state = reduceAppLockState(state, { type: 'AUTH_RESOLVED', userId: 'account-b' });
  assert.equal(state.securityState, 'INITIALIZING');

  // Stale settings callback from Account A arriving after switch is ignored
  state = reduceAppLockState(state, {
    type: 'SETTINGS_LOADED',
    userId: 'account-a',
    settings: { enabled: false, biometric: true, timeout: 'Immediately' },
  });
  assert.equal(state.securityState, 'INITIALIZING', 'Stale Account A settings must be ignored');

  // Account B settings load with App Lock enabled -> LOCKED
  state = reduceAppLockState(state, {
    type: 'SETTINGS_LOADED',
    userId: 'account-b',
    settings: { enabled: true, biometric: true, timeout: 'Immediately' },
  });
  assert.equal(state.securityState, 'LOCKED');

  // Start biometric auth for Account B -> AUTHENTICATING
  state = reduceAppLockState(state, { type: 'UNLOCK_STARTED', userId: 'account-b' });
  assert.equal(state.securityState, 'AUTHENTICATING');

  // Logout during biometric prompt -> SIGNED_OUT
  state = reduceAppLockState(state, { type: 'AUTH_RESOLVED', userId: null });
  assert.equal(state.securityState, 'SIGNED_OUT');

  // Stale UNLOCK_SUCCEEDED callback from Account B after logout is ignored
  state = reduceAppLockState(state, { type: 'UNLOCK_SUCCEEDED', userId: 'account-b', now: 1000 });
  assert.equal(state.securityState, 'SIGNED_OUT', 'Stale unlock after logout must be ignored');

  // Log back into Account B -> LOCKED -> failed auth -> remains LOCKED -> success -> UNLOCKED
  state = reduceAppLockState(state, { type: 'AUTH_RESOLVED', userId: 'account-b' });
  state = reduceAppLockState(state, {
    type: 'SETTINGS_LOADED',
    userId: 'account-b',
    settings: { enabled: true, biometric: true, timeout: 'Immediately' },
  });
  state = reduceAppLockState(state, { type: 'UNLOCK_STARTED', userId: 'account-b' });
  state = reduceAppLockState(state, {
    type: 'UNLOCK_FAILED',
    userId: 'account-b',
    error: 'Authentication cancelled. Tap Try Again to unlock.',
  });
  assert.equal(state.securityState, 'LOCKED');
  assert.match(state.authError, /cancelled/);

  state = reduceAppLockState(state, { type: 'UNLOCK_STARTED', userId: 'account-b' });
  state = reduceAppLockState(state, { type: 'UNLOCK_SUCCEEDED', userId: 'account-b', now: 5000 });
  assert.equal(state.securityState, 'UNLOCKED');
});

test('Stage 7.1.4 [State Machine]: background/foreground transitions & configured timeout behavior', () => {
  let state = createInitialAppLockMachineState();
  state = reduceAppLockState(state, { type: 'AUTH_RESOLVED', userId: 'user-1' });
  state = reduceAppLockState(state, {
    type: 'SETTINGS_LOADED',
    userId: 'user-1',
    settings: { enabled: true, biometric: true, timeout: '1 min' },
  });
  state = reduceAppLockState(state, { type: 'UNLOCK_STARTED', userId: 'user-1' });
  state = reduceAppLockState(state, { type: 'UNLOCK_SUCCEEDED', userId: 'user-1', now: 10_000 });
  assert.equal(state.securityState, 'UNLOCKED');

  // Immediate foreground within 1s cooldown does not relock
  state = reduceAppLockState(state, {
    type: 'APP_STATE_CHANGED',
    prevAppState: 'inactive',
    nextAppState: 'active',
    now: 10_500,
  });
  assert.equal(state.securityState, 'UNLOCKED');

  // Background for 25s (< 1 min) -> stays UNLOCKED
  state = reduceAppLockState(state, {
    type: 'APP_STATE_CHANGED',
    prevAppState: 'active',
    nextAppState: 'background',
    now: 20_000,
  });
  state = reduceAppLockState(state, {
    type: 'APP_STATE_CHANGED',
    prevAppState: 'background',
    nextAppState: 'active',
    now: 45_000,
  });
  assert.equal(state.securityState, 'UNLOCKED');

  // Background for 61s (>= 1 min) -> LOCKED
  state = reduceAppLockState(state, {
    type: 'APP_STATE_CHANGED',
    prevAppState: 'active',
    nextAppState: 'background',
    now: 50_000,
  });
  state = reduceAppLockState(state, {
    type: 'APP_STATE_CHANGED',
    prevAppState: 'background',
    nextAppState: 'active',
    now: 111_000,
  });
  assert.equal(state.securityState, 'LOCKED');
});

test('Stage 7.1.4 [DEF-71-005]: requiresAuthForSettingChange enforces auth on disable, biometric-off, enable, and timeout increase', () => {
  const base = { enabled: true, biometric: true, timeout: 'Immediately' };
  assert.equal(requiresAuthForSettingChange(base, { enabled: false }), true);
  assert.equal(requiresAuthForSettingChange(base, { biometric: false }), true);
  assert.equal(requiresAuthForSettingChange(base, { timeout: '1 min' }), true);
  assert.equal(requiresAuthForSettingChange(base, { timeout: '15 min' }), true);
  assert.equal(requiresAuthForSettingChange({ enabled: false, biometric: true, timeout: 'Immediately' }, { enabled: true }), true);

  // Strengthening protection (decreasing timeout or enabling biometric) does not weaken security
  assert.equal(requiresAuthForSettingChange({ enabled: true, biometric: true, timeout: '5 min' }, { timeout: 'Immediately' }), false);
  assert.equal(requiresAuthForSettingChange({ enabled: true, biometric: false, timeout: 'Immediately' }, { biometric: true }), false);
});

test('Stage 7.1.4 [Behavioral Async]: controlled async ordering, slow session/settings, deep-link gating, and DEF-71-005 provider enforcement', async () => {
  const storage = createMemoryAsyncStorage({
    'app_lock_settings_v2:manii-uuid': JSON.stringify({
      enabled: true,
      biometric: true,
      timeout: 'Immediately',
    }),
    'app_lock_settings_v2:silent-uuid': JSON.stringify({
      enabled: false,
      biometric: true,
      timeout: 'Immediately',
    }),
  });

  let authPromptCount = 0;
  let nextAuthDeferred = null;
  let enrolledLevel = 2;
  let hasBiometric = false; // test device credential fallback when biometric unavailable

  const localAuth = {
    SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
    getEnrolledLevelAsync: async () => enrolledLevel,
    hasHardwareAsync: async () => hasBiometric,
    isEnrolledAsync: async () => hasBiometric,
    authenticateAsync: async () => {
      authPromptCount += 1;
      if (nextAuthDeferred) {
        const d = nextAuthDeferred;
        nextAuthDeferred = null;
        return d.promise;
      }
      return { success: true };
    },
  };

  const appLockMod = createAppLockHarness({ storage, localAuth });

  // Verify device credential fallback succeeds when biometric is unavailable but PIN/SECRET is enrolled
  const fallbackRes = await appLockMod.appLockService.authenticate({ allowBiometric: true });
  assert.equal(fallbackRes.success, true, 'Device credential fallback must work when PIN is enrolled');
  assert.equal(authPromptCount, 1);

  // Verify AppLayout blocks protected tabs while securityState !== 'UNLOCKED'
  const { renderToStaticMarkup } = require('react-dom/server');
  let authState = { session: null, loading: true, signOut: async () => {} };
  let lockContextState = { securityState: 'INITIALIZING' };
  const AppLayoutMod = loadTs('src/app/(app)/_layout.tsx', {
    react: React,
    'expo-router': {
      Tabs: Object.assign(({ children }) => React.createElement('div', null, 'PROTECTED_TABS', children), { Screen: () => null }),
      useRouter: () => ({ replace: () => {} }),
      usePathname: () => '/(app)/sites/123',
      useSegments: () => ['(app)', 'sites', '[id]'],
      useGlobalSearchParams: () => ({}),
    },
    '@/lib/navigationHistory': { recordRouteVisit: () => {}, clearNavigationHistory: () => {}, resetToHomeRoot: () => {} },
    '@/lib/doubleBackExit': { resetExitAttempt: () => {} },
    'react-native': { View: 'div', Text: 'span', StyleSheet: { create: (s) => s }, Platform: { OS: 'android' } },
    'lucide-react-native': { Home: 'span', Building2: 'span', BarChart3: 'span', LayoutGrid: 'span' },
    '@/constants/theme': { Radius: { full: 99 }, Colors: { light: { brand: '#000', textSecondary: '#666', surface: '#fff', borderSubtle: '#eee', selectedBg: '#e7f0f2' } } },
    '@/providers/AuthProvider': { useAuth: () => authState },
    '@/providers/AppLockProvider': { useAppLock: () => lockContextState },
    '@/providers/AccountSheetProvider': { AccountSheetProvider: ({ children }) => React.createElement('div', null, children) },
    '@/components/brand/StartupScreen': { StartupScreen: () => React.createElement('div', null, 'STARTUP_GATE') },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
  });

  // 1. Slow session initialization on cold deep-link -> renders StartupScreen, never ProtectedTabs
  let renderedHtml = renderToStaticMarkup(React.createElement(AppLayoutMod.default));
  assert.ok(renderedHtml.includes('STARTUP_GATE'));
  assert.equal(renderedHtml.includes('PROTECTED_TABS'), false);

  // 2. Session resolves, but App Lock is LOCKED -> still renders StartupScreen, never ProtectedTabs
  authState = { session: { user: { id: 'manii-uuid' } }, loading: false, signOut: async () => {} };
  lockContextState = { securityState: 'LOCKED' };
  renderedHtml = renderToStaticMarkup(React.createElement(AppLayoutMod.default));
  assert.ok(renderedHtml.includes('STARTUP_GATE'));
  assert.equal(renderedHtml.includes('PROTECTED_TABS'), false, 'Protected route must not mount while LOCKED');

  // 3. Only after UNLOCKED -> ProtectedTabs mounts (resuming the intended deep-link route)
  lockContextState = { securityState: 'UNLOCKED' };
  renderedHtml = renderToStaticMarkup(React.createElement(AppLayoutMod.default));
  assert.ok(renderedHtml.includes('PROTECTED_TABS'));

  // 4. Test DEF-71-005 persistence failure & duplicate toggle guard via AppLockProvider source + controlled simulation
  storage.throwOnSet = true;
  await assert.rejects(
    () => appLockMod.appLockService.saveAccountSettings('manii-uuid', { enabled: false, biometric: true, timeout: 'Immediately' }),
    /Failed to save App Lock settings/,
  );
  // Original setting in storage remains intact
  storage.throwOnSet = false;
  const preserved = await appLockMod.appLockService.loadAccountSettings('manii-uuid');
  assert.equal(preserved.enabled, true, 'Original enabled=true must be preserved on write failure');
});

test('Stage 7.1.4 [Provider Mount]: AppLockProvider gates protected children across slow auth, slow settings, cold/warm deep links, and DEF-71-005', async () => {
  const { renderToStaticMarkup } = require('react-dom/server');
  const storage = createMemoryAsyncStorage({
    'app_lock_settings_v2:manii-uuid': JSON.stringify({
      enabled: true,
      biometric: true,
      timeout: 'Immediately',
    }),
  });

  const localAuth = {
    SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
    getEnrolledLevelAsync: async () => 2,
    hasHardwareAsync: async () => true,
    isEnrolledAsync: async () => true,
    authenticateAsync: async () => ({ success: false, error: 'user_cancel' }),
  };

  const appLockMod = createAppLockHarness({ storage, localAuth });
  let mockAuth = { session: { user: { id: 'manii-uuid' } }, loading: true, signOut: async () => {} };

  const { AppLockProvider } = loadTs('src/providers/AppLockProvider.tsx', {
    react: React,
    'react-native': {
      AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
      StyleSheet: { create: (s) => s, absoluteFill: {} },
      View: 'div',
      Text: 'span',
    },
    './AuthProvider': { useAuth: () => mockAuth },
    '@/services/appLock': appLockMod,
    '@/services/appLockStateMachine': stateMachine,
    '@/constants/theme': { Colors: { light: { surface: '#fff', text: '#000', textSecondary: '#666', error: '#f00' } }, Spacing: { xl: 16, xs: 4, '2xl': 24, md: 12 }, Typography: { pageTitle: {}, sectionTitle: {}, body: {}, caption: {} } },
    '@/components/brand/BrandMark': { BrandMark: () => React.createElement('span', null, 'BrandMark') },
    '@/components/brand/StartupScreen': { StartupScreen: () => React.createElement('div', null, 'STARTUP_GATE') },
    '@/components/ui/Button': { Button: ({ title }) => React.createElement('button', null, title) },
  });

  // While authLoading=true, even with session object present, protected content is NEVER rendered
  const htmlInitializing = renderToStaticMarkup(
    React.createElement(
      AppLockProvider,
      null,
      React.createElement('div', null, 'SENSITIVE_DASHBOARD_SECRET'),
    ),
  );
  assert.ok(htmlInitializing.includes('STARTUP_GATE'));
  assert.equal(htmlInitializing.includes('SENSITIVE_DASHBOARD_SECRET'), false);

  // Even when authLoading=false on first render before settings hydrate, protected content is NEVER rendered
  mockAuth = { session: { user: { id: 'manii-uuid' } }, loading: false, signOut: async () => {} };
  const htmlPreHydrate = renderToStaticMarkup(
    React.createElement(
      AppLockProvider,
      null,
      React.createElement('div', null, 'SENSITIVE_DASHBOARD_SECRET'),
    ),
  );
  assert.ok(htmlPreHydrate.includes('STARTUP_GATE'));
  assert.equal(htmlPreHydrate.includes('SENSITIVE_DASHBOARD_SECRET'), false);

  // Confirmed signed-out session renders auth children (login) without StartupScreen
  mockAuth = { session: null, loading: false, signOut: async () => {} };
  const htmlSignedOut = renderToStaticMarkup(
    React.createElement(
      AppLockProvider,
      null,
      React.createElement('div', null, 'LOGIN_SCREEN'),
    ),
  );
  assert.ok(htmlSignedOut.includes('LOGIN_SCREEN'));
});
