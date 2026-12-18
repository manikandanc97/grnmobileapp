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

test('Notifications navigation: Home -> Notifications -> Back returns cleanly without stale stacks', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  nav.recordRouteVisit('/');
  nav.recordRouteVisit('/more/notifications');

  const router1 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(router1, '/more/notifications', '/(app)');
  assert.deepEqual(router1.calls, [{ type: 'back' }]);
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)']);
});

test('Repeated navigation to Notifications never loops or leaks unrelated screens', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  // Home -> Notifications -> Back -> Home
  nav.recordRouteVisit('/');
  nav.recordRouteVisit('/more/notifications');
  const r1 = createMockRouter({ canGoBack: false, canDismiss: false });
  nav.navigateBack(r1, '/more/notifications');
  assert.deepEqual(r1.calls, [{ type: 'navigate', href: '/(app)' }]);
  nav.recordRouteVisit('/');

  nav.recordRouteVisit('/more/notifications');
  const r2 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(r2, '/more/notifications');
  assert.deepEqual(r2.calls, [{ type: 'back' }]);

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

  const tabsLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/(tabs)/_layout.tsx'), 'utf8');
  assert.match(tabsLayoutSrc, /handleSitesTabPress\(navigation/);
  assert.doesNotMatch(tabsLayoutSrc, /popToTopOnBlur:\s*true/);

  const appLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/_layout.tsx'), 'utf8');
  assert.match(appLayoutSrc, /clearNavigationHistory\(\)/);

  const notificationsSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/more/notifications.tsx'), 'utf8');
  assert.doesNotMatch(notificationsSrc, /BackHandler/);

  const laborSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/labor/index.tsx'), 'utf8');
  assert.doesNotMatch(laborSrc, /BackHandler/);

  const siteDetailSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/sites/[id].tsx'), 'utf8');
  assert.doesNotMatch(siteDetailSrc, /BackHandler/);

  const siteFormSrc = fs.readFileSync(path.join(ROOT, 'src/components/forms/SiteForm.tsx'), 'utf8');
  assert.match(siteFormSrc, /confirmDiscard/);
  const siteFormModalSrc = fs.readFileSync(path.join(ROOT, 'src/components/sites/SiteFormModal.tsx'), 'utf8');
  assert.match(siteFormModalSrc, /onClose=\{handleRequestClose\}/);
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

  // AccountBottomSheet must not expose tokens/credentials and must include Account + Sign-in Method
  const sheetSrc = fs.readFileSync(path.join(ROOT, 'src/components/account/AccountBottomSheet.tsx'), 'utf8');
  assert.match(sheetSrc, /title="Account"/);
  assert.match(sheetSrc, /title="Sign-in Method"/);
  assert.doesNotMatch(sheetSrc, /access_token|refresh_token|service_role/);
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
  assert.deepEqual(calls, ['back']);

  // resetToHomeRoot clears accumulated tab history
  nav.resetToHomeRoot();
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)']);
});

test('Root, tab, overlay, form, and detail navigation wiring enforces enterprise back priority', () => {
  const tabsLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/(tabs)/_layout.tsx'), 'utf8');
  assert.match(tabsLayoutSrc, /backBehavior="initialRoute"/);
  assert.doesNotMatch(tabsLayoutSrc, /backBehavior="history"/);
  assert.match(tabsLayoutSrc, /resetToHomeRoot\(\)/);
  assert.match(tabsLayoutSrc, /resetExitAttempt\(\{\s*dismissToast:\s*true\s*\}\)/);

  const homeSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/(tabs)/index.tsx'), 'utf8');
  assert.match(homeSrc, /useDoubleBackToExit\(\{\s*enabled:\s*true/);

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

test('Module stack layouts define deterministic index root and Sites tabPress clears stale filter', () => {
  for (const nestedLayout of [
    'src/app/(app)/materials/_layout.tsx',
    'src/app/(app)/expenses/_layout.tsx',
    'src/app/(app)/labor/_layout.tsx',
  ]) {
    const src = fs.readFileSync(path.join(ROOT, nestedLayout), 'utf8');
    assert.match(src, /unstable_settings\s*=\s*\{\s*initialRouteName:\s*'index'/, `${nestedLayout} must set unstable_settings.initialRouteName`);
    assert.match(src, /<Stack\.Screen name="index"/, `${nestedLayout} must register index Stack.Screen`);
  }

  const tabsLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/(tabs)/_layout.tsx'), 'utf8');
  assert.match(tabsLayoutSrc, /name="sites"[\s\S]*?tabPress:\s*\(\)\s*=>/);
  assert.match(tabsLayoutSrc, /handleSitesTabPress\(navigation/);
});

test('Critical cross-tab sequence: Home -> Site A -> Reports(Site A) -> Site B -> Back -> Reports(Site A) -> Site A -> Home', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  // 1. Home -> Site A (with leaked global params simulated)
  nav.recordRouteVisit('/(app)', { stale: '1' });
  nav.recordRouteVisit('/(app)/sites/site-a', { id: 'site-a', from: 'home', siteId: 'leaked' });
  // 2. Reports for Site A
  nav.recordRouteVisit('/(app)/reports', { siteId: 'site-a', id: 'site-a', from: 'home' });
  // 3. Site B from Reports
  nav.recordRouteVisit('/(app)/sites/site-b', { id: 'site-b', siteId: 'site-a' });

  assert.deepEqual(nav.getNavigationHistorySnapshot(), [
    '/(app)',
    '/(app)/sites/site-a',
    '/(app)/reports',
    '/(app)/sites/site-b',
  ]);

  // Back from Site B -> must POP 1 (NOT POP_TO_TOP / dismissAll) and return to Reports for Site A
  const calls1 = [];
  const dispatched1 = [];
  const r1 = {
    canGoBack: () => true,
    canDismiss: () => true,
    back: () => calls1.push('back'),
    dismissAll: () => calls1.push('dismissAll'),
    navigate: (href) => calls1.push(href),
    replace: (href) => calls1.push(href),
  };
  const sitesStackWithTwo = {
    getState: () => ({ type: 'stack', index: 2 }),
    dispatch: (action) => dispatched1.push(action),
  };
  nav.navigateBack(r1, '/(app)/sites/site-b', '/(app)/sites', sitesStackWithTwo);
  assert.deepEqual(calls1, ['back']);

  // Back from Reports for Site A -> returns to Site A (with from=home, without duplicated id)
  const calls2 = [];
  const r2 = createMockRouter({ canGoBack: false, canDismiss: false });
  nav.navigateBack(r2, '/(app)/reports', '/(app)');
  assert.deepEqual(r2.calls, [
    { type: 'navigate', href: { pathname: '/(app)/sites/site-a', params: { from: 'home' } } },
  ]);

  // Back from Site A -> no sites/* left in history -> POP_TO_TOP and returns to Home
  const calls3 = [];
  const dispatched3 = [];
  const r3 = {
    canGoBack: () => true,
    canDismiss: () => false,
    back: () => calls3.push('back'),
    dismissAll: () => calls3.push('dismissAll'),
    navigate: (href) => calls3.push(href),
    replace: (href) => calls3.push(href),
  };
  const sitesStackWithOne = {
    getState: () => ({ type: 'stack', index: 1 }),
    dispatch: (action) => dispatched3.push(action),
  };
  nav.navigateBack(r3, '/(app)/sites/site-a', '/(app)', sitesStackWithOne);
  assert.deepEqual(calls3, ['back']);
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)']);
});

test('Post-delete site navigation returns to originating screen and never reopens deleted site', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  const useSiteActionsSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useSiteActions.ts'), 'utf8');
  assert.match(useSiteActionsSrc, /navigateBack\(router,\s*currentPath,\s*fallback,\s*navigation\)/);
  assert.doesNotMatch(useSiteActionsSrc, /router\.replace\('\/\(app\)'\)|router\.replace\('\/\(app\)\/sites'\)/);

  // Simulate Reports -> Site Details -> Delete
  nav.clearNavigationHistory();
  nav.recordRouteVisit('/(app)');
  nav.recordRouteVisit('/(app)/reports', { siteId: 'site-x' });
  nav.recordRouteVisit('/(app)/sites/site-x', { id: 'site-x' });
  nav.removeRouteFromHistory('/(app)/sites/site-x');

  const r = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(r, '/(app)/sites/site-x', '/(app)/sites');
  assert.deepEqual(r.calls, [{ type: 'back' }]);
  assert.equal(nav.getNavigationHistorySnapshot().includes('/(app)/sites/site-x'), false);

  // Simulate Notifications -> Site Details -> Delete
  nav.clearNavigationHistory();
  nav.recordRouteVisit('/(app)');
  nav.recordRouteVisit('/(app)/more/notifications');
  nav.recordRouteVisit('/(app)/sites/site-y', { id: 'site-y' });
  nav.removeRouteFromHistory('/(app)/sites/site-y');

  const r2 = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(r2, '/(app)/sites/site-y', '/(app)/sites');
  assert.deepEqual(r2.calls, [{ type: 'back' }]);
});

test('safePush deduplicates rapid double-taps (including Weekly Report and dynamic [id] targets)', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  const siteDetailSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/sites/[id].tsx'), 'utf8');
  assert.doesNotMatch(siteDetailSrc, /router\.push\(/);
  assert.match(siteDetailSrc, /safePush\(router,\s*\{\s*pathname:\s*'\/\(app\)\/labor\/weekly'/);

  const pushed = [];
  const mockRouter = {
    push: (target) => pushed.push(target),
  };

  assert.equal(nav.safePush(mockRouter, { pathname: '/(app)/labor/weekly', params: { siteId: 'site-1' } }), true);
  assert.equal(nav.safePush(mockRouter, { pathname: '/(app)/labor/weekly', params: { siteId: 'site-1' } }), false);
  assert.equal(pushed.length, 1);

  // Dynamic [id] object and resolved string path share the same dedup key
  assert.equal(nav.safePush(mockRouter, { pathname: '/(app)/sites/[id]', params: { id: 'site-1' } }), true);
  assert.equal(nav.safePush(mockRouter, '/(app)/sites/site-1'), false);
  assert.equal(pushed.length, 2);
});

test('navigationHistory preserves expenses period/status, add date, and cash-book siteName params on back navigation', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();
  nav.resetNavigationGuard();

  nav.recordRouteVisit('/(app)');
  nav.recordRouteVisit('/(app)/expenses', { siteId: 'site-1', period: 'This Month', status: 'Pending' });
  nav.recordRouteVisit('/(app)/expenses/add', { siteId: 'site-1', date: '2026-12-09' });

  let lastNav = null;
  const mockRouter = {
    canGoBack: () => false,
    canDismiss: () => false,
    dismissAll: () => {},
    navigate: (target) => { lastNav = target; },
    replace: (target) => { lastNav = target; },
    back: () => {},
    push: () => {},
  };

  nav.navigateBack(mockRouter, '/(app)/expenses/add', '/(app)');
  assert.deepEqual(lastNav, {
    pathname: '/(app)/expenses',
    params: { siteId: 'site-1', period: 'This Month', status: 'Pending' },
  });

  // Also verify materials/add date and cash-book siteName are preserved in history
  nav.recordRouteVisit('/(app)/cash-book', { siteId: 'site-2', siteName: 'Metro Phase 2' });
  nav.recordRouteVisit('/(app)/materials/add', { siteId: 'site-2', date: '2026-12-08' });
  nav.navigateBack(mockRouter, '/(app)/materials/add', '/(app)');
  assert.deepEqual(lastNav, {
    pathname: '/(app)/cash-book',
    params: { siteId: 'site-2', siteName: 'Metro Phase 2' },
  });
});

test('handleSitesTabPress clears stale filter params on Sites tab', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();
  nav.recordRouteVisit('/(app)');
  nav.recordRouteVisit('/(app)/sites/site-A', { id: 'site-A', from: 'home' });
  nav.recordRouteVisit('/(app)/reports', { siteId: 'site-A' });

  const navigated = [];
  nav.handleSitesTabPress({
    getState: () => ({
      index: 2,
      routes: [
        { name: 'index' },
        { name: 'sites', params: { filter: 'Active' } },
        { name: 'reports' },
      ],
    }),
    navigate: (name, params) => navigated.push({ name, params }),
  });

  assert.deepEqual(navigated, [{ name: 'sites', params: { filter: undefined } }]);
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)', '/(app)/reports']);
});
