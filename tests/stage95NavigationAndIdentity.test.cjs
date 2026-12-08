const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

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
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

function createMockRouter({ canGoBack = false, canDismiss = false } = {}) {
  const calls = [];
  return {
    calls,
    canGoBack: () => canGoBack,
    canDismiss: () => canDismiss,
    back: () => calls.push({ type: 'back' }),
    dismissAll: () => calls.push({ type: 'dismissAll' }),
    navigate: (href) => calls.push({ type: 'navigate', href }),
    replace: (href) => calls.push({ type: 'replace', href }),
  };
}

test('DEF-94-001 & DEF-94-002: Settings -> Profile -> Back and Settings -> About -> Back return to Settings without stale stacks', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  nav.recordRouteVisit('/');
  nav.recordRouteVisit('/settings');
  nav.recordRouteVisit('/more/profile');

  const router1 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(router1, '/more/profile');
  assert.deepEqual(router1.calls, [
    { type: 'dismissAll' },
    { type: 'navigate', href: '/(app)/settings' },
  ]);

  // Simulate returning to Settings and visiting About
  nav.recordRouteVisit('/settings');
  nav.recordRouteVisit('/more/about');

  const router2 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(router2, '/more/about');
  assert.deepEqual(router2.calls, [
    { type: 'dismissAll' },
    { type: 'navigate', href: '/(app)/settings' },
  ]);
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)', '/(app)/settings']);
});

test('Repeated navigation between Profile, About, and Notifications never loops or leaks unrelated screens', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  // Home -> Notifications -> Back -> Home
  nav.recordRouteVisit('/');
  nav.recordRouteVisit('/more/notifications');
  const r1 = createMockRouter({ canGoBack: false, canDismiss: false });
  nav.navigateBack(r1, '/more/notifications');
  assert.deepEqual(r1.calls, [{ type: 'navigate', href: '/(app)' }]);
  nav.recordRouteVisit('/');

  // Home -> Settings -> Profile -> Back -> About -> Back -> Notifications -> Back
  nav.recordRouteVisit('/settings');
  nav.recordRouteVisit('/more/profile');
  const r2 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(r2, '/more/profile');
  assert.deepEqual(r2.calls, [{ type: 'dismissAll' }, { type: 'navigate', href: '/(app)/settings' }]);

  nav.recordRouteVisit('/settings');
  nav.recordRouteVisit('/more/about');
  const r3 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(r3, '/more/about');
  assert.deepEqual(r3.calls, [{ type: 'dismissAll' }, { type: 'navigate', href: '/(app)/settings' }]);

  nav.recordRouteVisit('/settings');
  nav.recordRouteVisit('/more/notifications');
  const r4 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(r4, '/more/notifications');
  assert.deepEqual(r4.calls, [{ type: 'dismissAll' }, { type: 'navigate', href: '/(app)/settings' }]);

  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)', '/(app)/settings']);
});

test('Same-stack navigation uses router.back() and pops A -> B -> A cycles cleanly', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  nav.recordRouteVisit('/');
  nav.recordRouteVisit('/labor');
  nav.recordRouteVisit('/labor/weekly');

  const r1 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(r1, '/labor/weekly');
  assert.deepEqual(r1.calls, [{ type: 'back' }]);

  // Simulate router.back() returning directly without navigateBack
  nav.recordRouteVisit('/labor/weekly');
  nav.recordRouteVisit('/labor');
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)', '/(app)/labor']);
});

test('Hidden-tab cross-navigation (Site Details -> Materials -> Back) and deep-link fallback work safely', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  nav.recordRouteVisit('/sites');
  nav.recordRouteVisit('/sites/site-1');
  nav.recordRouteVisit('/materials');

  const r1 = createMockRouter({ canGoBack: false, canDismiss: false });
  nav.navigateBack(r1, '/materials');
  assert.deepEqual(r1.calls, [{ type: 'navigate', href: '/(app)/sites/site-1' }]);

  // Deep link with empty history falls back safely without exiting or looping
  nav.clearNavigationHistory();
  const r2 = createMockRouter({ canGoBack: false, canDismiss: false });
  nav.navigateBack(r2, '/more/profile');
  assert.deepEqual(r2.calls, [{ type: 'navigate', href: '/(app)' }]);

  const r3 = createMockRouter({ canGoBack: false, canDismiss: false });
  nav.navigateBack(r3, '/sites/site-99', '/(app)/sites');
  assert.deepEqual(r3.calls, [{ type: 'navigate', href: '/(app)/sites' }]);
});

test('Auth routes are ignored in app history and clearNavigationHistory resets stack', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  nav.recordRouteVisit('/(auth)');
  nav.recordRouteVisit('/verify-otp');
  assert.deepEqual(nav.getNavigationHistorySnapshot(), []);

  nav.recordRouteVisit('/settings');
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)/settings']);
  nav.clearNavigationHistory();
  assert.deepEqual(nav.getNavigationHistorySnapshot(), []);
});

test('Shared ScreenHeader hardware back and layout protections are wired without duplicated BackHandlers', () => {
  const headerSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/ScreenHeader.tsx'), 'utf8');
  assert.match(headerSrc, /useFocusEffect/);
  assert.match(headerSrc, /BackHandler\.addEventListener\('hardwareBackPress'/);
  assert.match(headerSrc, /if\s*\(isDrawerOpen\)/);

  const appLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/_layout.tsx'), 'utf8');
  assert.match(appLayoutSrc, /name="more"\s+options=\{\{\s*href:\s*null,\s*popToTopOnBlur:\s*true\s*\}\}/);
  assert.match(appLayoutSrc, /clearNavigationHistory\(\)/);

  const moreLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/more/_layout.tsx'), 'utf8');
  assert.match(moreLayoutSrc, /initialRouteName="index"/);
  assert.match(moreLayoutSrc, /gestureEnabled:\s*false/);

  const notificationsSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/more/notifications.tsx'), 'utf8');
  assert.doesNotMatch(notificationsSrc, /BackHandler/);

  const laborSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/labor/index.tsx'), 'utf8');
  assert.doesNotMatch(laborSrc, /BackHandler/);

  const siteDetailSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/sites/[id].tsx'), 'utf8');
  assert.doesNotMatch(siteDetailSrc, /BackHandler/);

  const siteFormSrc = fs.readFileSync(path.join(ROOT, 'src/components/forms/SiteForm.tsx'), 'utf8');
  assert.match(siteFormSrc, /onBack=\{handleCancel\}/);
});

test('Account identity verification validates UUID via Supabase Auth and clears on logout or account switch', async () => {
  const identity = loadTs('src/lib/accountIdentity.ts');
  const uuidA = '11111111-1111-4111-8111-111111111111';
  const uuidB = '22222222-2222-4222-8222-222222222222';

  // Validated session returns UUID
  const clientOk = {
    auth: {
      getUser: async () => ({ data: { user: { id: uuidA } }, error: null }),
    },
  };
  const resOk = await identity.resolveVerifiedUserId(clientOk, { user: { id: uuidA } });
  assert.deepEqual(resOk, { status: 'verified', userId: uuidA });

  // Mismatched user ID is rejected
  const clientMismatch = {
    auth: {
      getUser: async () => ({ data: { user: { id: uuidB } }, error: null }),
    },
  };
  const resMismatch = await identity.resolveVerifiedUserId(clientMismatch, { user: { id: uuidA } });
  assert.deepEqual(resMismatch, { status: 'error', userId: null });

  // Auth error clears identity
  const clientErr = {
    auth: {
      getUser: async () => ({ data: { user: null }, error: new Error('Invalid JWT') }),
    },
  };
  const resErr = await identity.resolveVerifiedUserId(clientErr, { user: { id: uuidA } });
  assert.deepEqual(resErr, { status: 'error', userId: null });

  // Logout (session = null) immediately clears displayed UUID
  assert.equal(identity.selectActiveVerifiedUserId(uuidA, null), null);

  // Account switch (session.user.id changed to uuidB) immediately clears uuidA
  assert.equal(identity.selectActiveVerifiedUserId(uuidA, { user: { id: uuidB } }), null);
  assert.equal(identity.selectActiveVerifiedUserId(uuidB, { user: { id: uuidB } }), uuidB);

  // Profile screen must not expose tokens/credentials and must include Account Information + Copy User ID
  const profileSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/more/profile.tsx'), 'utf8');
  assert.match(profileSrc, /Account Information/);
  assert.match(profileSrc, /Copy User ID/);
  assert.doesNotMatch(profileSrc, /access_token|refresh_token|service_role/);
});
