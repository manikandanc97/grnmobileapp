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

test('Account/More navigation: Home -> Profile -> Back and Home -> About -> Back return cleanly without stale stacks', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  nav.recordRouteVisit('/');
  nav.recordRouteVisit('/more/profile');

  const router1 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(router1, '/more/profile', '/(app)/more');
  assert.deepEqual(router1.calls, [
    { type: 'dismissAll' },
    { type: 'navigate', href: '/(app)' },
  ]);

  // Simulate opening About from My Account sheet on Home or More
  nav.recordRouteVisit('/more');
  nav.recordRouteVisit('/more/about');

  const router2 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(router2, '/more/about', '/(app)/more');
  assert.deepEqual(router2.calls, [{ type: 'back' }]);
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)', '/(app)/more']);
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

  // Home -> More -> Profile -> Back -> About -> Back -> Notifications -> Back
  nav.recordRouteVisit('/more');
  nav.recordRouteVisit('/more/profile');
  const r2 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(r2, '/more/profile', '/(app)/more');
  assert.deepEqual(r2.calls, [{ type: 'back' }]);

  nav.recordRouteVisit('/more');
  nav.recordRouteVisit('/more/about');
  const r3 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(r3, '/more/about', '/(app)/more');
  assert.deepEqual(r3.calls, [{ type: 'back' }]);

  nav.recordRouteVisit('/');
  nav.recordRouteVisit('/more/notifications');
  const r4 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(r4, '/more/notifications');
  assert.deepEqual(r4.calls, [{ type: 'dismissAll' }, { type: 'navigate', href: '/(app)' }]);

  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)']);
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

  nav.recordRouteVisit('/more');
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)/more']);
  nav.clearNavigationHistory();
  assert.deepEqual(nav.getNavigationHistorySnapshot(), []);
});

test('Shared ScreenHeader hardware back and layout protections are wired without duplicated BackHandlers', () => {
  const headerSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/ScreenHeader.tsx'), 'utf8');
  assert.match(headerSrc, /useFocusEffect/);
  assert.match(headerSrc, /BackHandler\.addEventListener\('hardwareBackPress'/);
  assert.match(headerSrc, /if\s*\(showBack\)/);

  const appLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/_layout.tsx'), 'utf8');
  assert.match(appLayoutSrc, /name="more"[\s\S]*?popToTopOnBlur:\s*true/);
  assert.match(appLayoutSrc, /name="settings"\s+options=\{\{\s*href:\s*null\s*\}\}/);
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

  // Profile screen must not expose tokens/credentials and must include Account section + Full Name
  const profileSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/more/profile.tsx'), 'utf8');
  assert.match(profileSrc, /title="Account"/);
  assert.match(profileSrc, /title="Full Name"/);
  assert.doesNotMatch(profileSrc, /access_token|refresh_token|service_role/);
});

test('Double Back to Exit: first back shows one toast, second within 2000ms exits, expired window resets, exact boundary exits', () => {
  const toastMod = loadTs('src/lib/toast.ts');
  toastMod.toast.reset();
  const exitMod = loadTs('src/lib/doubleBackExit.ts', { '@/lib/toast': toastMod });
  const controller = new exitMod.DoubleBackExitController();

  const shownToasts = [];
  const unsub = toastMod.toast.subscribe((t) => {
    if (t) shownToasts.push(t);
  });

  let exitCount = 0;
  const onExit = () => {
    exitCount += 1;
  };

  // 1. First back press at t=1000
  assert.equal(controller.handleBackPress({ now: 1000, onExit }), true);
  assert.equal(exitCount, 0);
  assert.equal(shownToasts.length, 1);
  assert.equal(shownToasts[0].title, 'Press back again to exit');
  assert.equal(shownToasts[0].type, 'info');
  assert.equal(controller.hasPendingAttempt(1500), true);

  // 2. Expired window at t=3001 (> 2000ms) -> treated as new first back, NOT suppressed by ToastManager dedup
  assert.equal(controller.handleBackPress({ now: 3001, onExit }), true);
  assert.equal(exitCount, 0);
  assert.equal(shownToasts.length, 2);
  assert.equal(shownToasts[1].title, 'Press back again to exit');

  // 3. Exact 2000ms boundary at t=5001 (5001 - 3001 === 2000) -> exits without showing another toast
  assert.equal(controller.handleBackPress({ now: 5001, onExit }), true);
  assert.equal(exitCount, 1);
  assert.equal(shownToasts.length, 2);
  assert.equal(toastMod.toast.getActive(), null);
  assert.equal(controller.hasPendingAttempt(5001), false);

  // 4. Blocked by overlay/dialog -> resets attempt and returns false so higher-priority handler processes it
  assert.equal(controller.handleBackPress({ now: 10000, onExit }), true);
  assert.equal(controller.hasPendingAttempt(10500), true);
  assert.equal(controller.handleBackPress({ isBlocked: true, now: 10500, onExit }), false);
  assert.equal(exitCount, 1);
  assert.equal(controller.hasPendingAttempt(10500), false);
  assert.equal(toastMod.toast.getActive(), null);

  unsub();
  toastMod.toast.reset();
});

test('Double Back to Exit resets on appDialog show/dismiss and preserves non-exit mutation toasts', () => {
  const toastMod = loadTs('src/lib/toast.ts');
  toastMod.toast.reset();
  const exitMod = loadTs('src/lib/doubleBackExit.ts', { '@/lib/toast': toastMod });
  const dialogMod = loadTs('src/lib/appDialog.ts', { '@/lib/doubleBackExit': exitMod });

  let exitCount = 0;
  assert.equal(exitMod.doubleBackExit.handleBackPress({ now: 1000, onExit: () => { exitCount += 1; } }), true);
  assert.equal(exitMod.doubleBackExit.hasPendingAttempt(1500), true);

  // Opening a confirmation dialog resets pending exit attempt and clears exit toast
  dialogMod.appDialog.alert('Discard Changes?', 'Unsaved edits');
  assert.equal(exitMod.doubleBackExit.hasPendingAttempt(1600), false);
  assert.equal(toastMod.toast.getActive(), null);

  // Closing the dialog also keeps exit state reset
  dialogMod.appDialog.dismiss();
  assert.equal(exitMod.doubleBackExit.hasPendingAttempt(1700), false);

  // Non-exit mutation toast must not be dismissed by exit reset
  toastMod.toast.success('Saved locally', 'Queued for sync');
  exitMod.resetExitAttempt({ dismissToast: true });
  assert.equal(toastMod.toast.getActive()?.title, 'Saved locally');
  assert.equal(exitCount, 0);

  toastMod.toast.reset();
});

test('Home root clears stale navigation history and safeGoBack respects cross-tab originating screens', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  // Home -> Sites -> Site Details -> Home tab -> visiting Home resets history to [/(app)]
  nav.recordRouteVisit('/(app)');
  nav.recordRouteVisit('/(app)/sites');
  nav.recordRouteVisit('/(app)/sites/site-1');
  nav.recordRouteVisit('/(app)');
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)']);

  // Site Details -> Add Expense (even if expenses/index was visited earlier) -> Cancel returns to Site Details
  nav.clearNavigationHistory();
  nav.recordRouteVisit('/(app)');
  nav.recordRouteVisit('/(app)/expenses');
  nav.recordRouteVisit('/(app)/sites');
  nav.recordRouteVisit('/(app)/sites/site-1', { id: 'site-1' });
  nav.recordRouteVisit('/(app)/expenses/add', { siteId: 'site-1' });

  const calls = [];
  const dispatched = [];
  const router = {
    canGoBack: () => true,
    canDismiss: () => false,
    back: () => calls.push('back'),
    dismissAll: () => calls.push('dismissAll'),
    navigate: (href) => calls.push(href),
    replace: (href) => calls.push(href),
  };
  const stackNav = {
    getState: () => ({ type: 'stack', index: 1 }),
    dispatch: (action) => dispatched.push(action),
  };

  nav.safeGoBack(router, '/(app)/expenses/add', '/(app)/expenses', stackNav);
  assert.deepEqual(dispatched, [{ type: 'POP_TO_TOP' }]);
  assert.deepEqual(calls, [{ pathname: '/(app)/sites/site-1', params: { id: 'site-1' } }]);

  // resetToHomeRoot clears accumulated tab history
  nav.resetToHomeRoot();
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)']);
});

test('Root, tab, overlay, form, and detail navigation wiring enforces enterprise back priority', () => {
  const appLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/_layout.tsx'), 'utf8');
  assert.match(appLayoutSrc, /backBehavior="initialRoute"/);
  assert.doesNotMatch(appLayoutSrc, /backBehavior="history"/);
  assert.match(appLayoutSrc, /resetToHomeRoot\(\)/);
  assert.match(appLayoutSrc, /resetExitAttempt\(\{\s*dismissToast:\s*true\s*\}\)/);

  const homeSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/index.tsx'), 'utf8');
  assert.match(homeSrc, /useDoubleBackToExit\(\{\s*enabled:\s*true,\s*isBlocked:\s*isAccountSheetOpen\s*\}\)/);

  const loginSrc = fs.readFileSync(path.join(ROOT, 'src/app/(auth)/index.tsx'), 'utf8');
  assert.match(loginSrc, /useDoubleBackToExit\(\{\s*enabled:\s*true\s*\}\)/);

  const otpSrc = fs.readFileSync(path.join(ROOT, 'src/app/(auth)/verify-otp.tsx'), 'utf8');
  assert.doesNotMatch(otpSrc, /useDoubleBackToExit|exitApp/);

  const hookSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useDoubleBackToExit.ts'), 'utf8');
  assert.match(hookSrc, /useFocusEffect/);
  assert.match(hookSrc, /AppState\.addEventListener/);
  assert.match(hookSrc, /Keyboard\.addListener/);
  assert.match(hookSrc, /BackHandler\.addEventListener\('hardwareBackPress'/);
  assert.match(hookSrc, /BackHandler\.exitApp\(\)/);

  const offlineIndicatorSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/OfflineIndicator.tsx'), 'utf8');
  assert.match(offlineIndicatorSrc, /resetExitAttempt\(\{\s*dismissToast:\s*true\s*\}\)/);

  const modalSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/BottomSheetModal.tsx'), 'utf8');
  assert.match(modalSrc, /resetExitAttempt\(\{\s*dismissToast:\s*true\s*\}\)/);

  const accountProviderSrc = fs.readFileSync(path.join(ROOT, 'src/providers/AccountSheetProvider.tsx'), 'utf8');
  assert.match(accountProviderSrc, /resetExitAttempt\(\{\s*dismissToast:\s*true\s*\}\)/);

  const laborSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/labor/index.tsx'), 'utf8');
  assert.match(laborSrc, /confirmDiscard\(\(\) =>/);

  const matDetailSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/materials/[id].tsx'), 'utf8');
  assert.match(matDetailSrc, /safeGoBack\(router,\s*pathname/);

  const expDetailSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/expenses/[id].tsx'), 'utf8');
  assert.match(expDetailSrc, /safeGoBack\(router,\s*pathname/);
});
