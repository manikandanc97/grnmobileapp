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

test('Bottom navigation exposes exactly 4 primary tabs (Home, Sites, Reports, Search) and keeps module routes in Stack', () => {
  const tabsLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/(tabs)/_layout.tsx'), 'utf8');
  const appLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/_layout.tsx'), 'utf8');

  const tabScreens = [...tabsLayoutSrc.matchAll(/<Tabs\.Screen[\s\S]*?\/>/g)].map((m) => m[0]);
  assert.equal(tabScreens.length, 4, 'Expected exactly 4 visible bottom tabs');
  assert.ok(tabScreens[0].includes('name="index"') && tabScreens[0].includes("title: 'Home'"));
  assert.ok(tabScreens[1].includes('name="sites"') && tabScreens[1].includes("title: 'Sites'"));
  assert.ok(tabScreens[2].includes('name="reports"') && tabScreens[2].includes("title: 'Reports'"));
  assert.ok(tabScreens[3].includes('name="search"') && tabScreens[3].includes("title: 'Search'"));

  for (const stackRoute of ['(tabs)', 'sites/[id]', 'materials', 'labor', 'expenses', 'more/notifications', 'search']) {
    assert.ok(appLayoutSrc.includes(`name="${stackRoute}"`), `Expected Stack route ${stackRoute}`);
  }

  assert.match(tabsLayoutSrc, /size=\{24\}/);
  assert.match(tabsLayoutSrc, /strokeWidth=\{2\}/);
  assert.match(tabsLayoutSrc, /Colors\.light\.selectedBg/);
  assert.match(appLayoutSrc, /AccountSheetProvider/);
  assert.doesNotMatch(appLayoutSrc, /DrawerProvider/);
});

test('Top header shows BrandMark, Notification Bell, and ProfileAvatarButton without hamburger menu', () => {
  const headerSrc = fs.readFileSync(path.join(ROOT, 'src/components/dashboard/HomeHeader.tsx'), 'utf8');
  assert.match(headerSrc, /BrandMark/);
  assert.match(headerSrc, /Bell/);
  assert.match(headerSrc, /ProfileAvatarButton/);
  assert.match(headerSrc, /w-touch-min|TouchTargets\.min/);
  assert.doesNotMatch(headerSrc, /Menu|useDrawer|openDrawer/);

  const avatarBtnSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/ProfileAvatarButton.tsx'), 'utf8');
  assert.match(avatarBtnSrc, /useAccountSheet/);
  assert.match(avatarBtnSrc, /openAccountSheet/);
  assert.match(avatarBtnSrc, /TouchTargets\.min/);
});

test('AccountBottomSheet consolidates Edit Profile, Data Synchronization, About App, Sign Out, and version without App Lock or Settings page link', () => {
  const sheetSrc = fs.readFileSync(path.join(ROOT, 'src/components/account/AccountBottomSheet.tsx'), 'utf8');
  assert.match(sheetSrc, /BottomSheetModal/);
  assert.match(sheetSrc, /getUserDisplayProfile/);
  assert.match(sheetSrc, /title="Edit Profile"/);
  assert.match(sheetSrc, /title="Data Synchronization"/);
  assert.match(sheetSrc, /title="About App"/);
  assert.match(sheetSrc, /title="Sign Out"/);

  assert.doesNotMatch(sheetSrc, /useAppLock|title="App Lock"|title="Biometric Authentication"|title="Auto Lock"/);
  assert.doesNotMatch(sheetSrc, /\/\(app\)\/settings/);
  assert.doesNotMatch(sheetSrc, /title="Settings"/);
  assert.match(sheetSrc, /Constants\.expoConfig\?\.version/);

  // BottomSheetModal handles hardware back via onRequestClose
  const modalSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/BottomSheetModal.tsx'), 'utf8');
  assert.match(modalSrc, /onRequestClose=\{onClose\}/);
});

test('Legacy More and Settings routes are removed in favor of AccountBottomSheet and Search tab', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'src/app/(app)/settings.tsx')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/app/(app)/more/settings.tsx')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/app/(app)/more/index.tsx')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/app/(app)/more/profile.tsx')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/app/(app)/more/about.tsx')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/app/(app)/more/reports.tsx')), false);
});

test('AccountSheetProvider guards duplicate sign-out requests and passes pending offline count to SignOutConfirmDialog', () => {
  const providerSrc = fs.readFileSync(path.join(ROOT, 'src/providers/AccountSheetProvider.tsx'), 'utf8');
  assert.match(providerSrc, /signingOutRef\.current/);
  assert.match(providerSrc, /pendingOfflineCount=\{pendingOfflineCount\}/);
  assert.match(providerSrc, /'account-signout-err'/);

  const dialogSrc = fs.readFileSync(path.join(ROOT, 'src/components/auth/SignOutConfirmDialog.tsx'), 'utf8');
  assert.match(dialogSrc, /pendingOfflineCount > 0/);
  assert.match(dialogSrc, /unsynchronized offline change/);
});

test('getUserDisplayProfile extracts profile details and falls back cleanly without hardcoded sample names', () => {
  const identity = loadTs('src/lib/accountIdentity.ts');

  const googleProfile = identity.getUserDisplayProfile({
    email: 'engineer@grn.com',
    user_metadata: { full_name: 'Karthik Raja', avatar_url: 'https://example.com/a.jpg' },
  });
  assert.deepEqual(googleProfile, {
    displayName: 'Karthik Raja',
    email: 'engineer@grn.com',
    initials: 'KR',
    avatarUrl: 'https://example.com/a.jpg',
  });

  const fallbackProfile = identity.getUserDisplayProfile(null);
  assert.deepEqual(fallbackProfile, {
    displayName: 'Team Member',
    email: 'Authenticated User',
    initials: 'TM',
    avatarUrl: null,
  });
});

test('Obsolete DrawerProvider and showMenu references are completely removed', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'src/providers/DrawerProvider.tsx')), false);
  const screenHeaderSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/ScreenHeader.tsx'), 'utf8');
  assert.doesNotMatch(screenHeaderSrc, /useDrawer|showMenu/);
});

test('Repeated tab switching and More navigation keep history clean without stale stacks', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  nav.recordRouteVisit('/(app)');
  nav.recordRouteVisit('/(app)/sites');
  nav.recordRouteVisit('/(app)/reports');
  nav.recordRouteVisit('/(app)/more');
  nav.recordRouteVisit('/(app)/search');

  const router = {
    calls: [],
    canGoBack: () => false,
    canDismiss: () => false,
    back: () => {},
    dismissAll: () => {},
    navigate: (href) => router.calls.push(href),
    replace: (href) => router.calls.push(href),
  };

  nav.navigateBack(router, '/(app)/search');
  assert.deepEqual(router.calls, ['/(app)/more']);
});

test('navigationHistory preserves route params, purges deleted records, and resets nested stacks on cross-tab back', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  nav.recordRouteVisit('/(app)');
  nav.recordRouteVisit('/(app)/materials', { siteId: 'site-123' });
  nav.recordRouteVisit('/(app)/search');

  const navCalls = [];
  const dispatched = [];
  const router = {
    canGoBack: () => false,
    canDismiss: () => false,
    back: () => navCalls.push('back'),
    dismissAll: () => {},
    navigate: (href) => navCalls.push(href),
    replace: (href) => navCalls.push(href),
  };

  nav.navigateBack(router, '/(app)/search');
  assert.deepEqual(navCalls, [{ pathname: '/(app)/materials', params: { siteId: 'site-123' } }]);

  // Cross-tab back from nested sites/[id] to Home pops nested stack to top
  nav.clearNavigationHistory();
  nav.recordRouteVisit('/(app)');
  nav.recordRouteVisit('/(app)/sites/site-999', { id: 'site-999', from: 'home' });
  const navCalls2 = [];
  const stackNav = {
    getState: () => ({ type: 'stack', index: 1 }),
    dispatch: (action) => dispatched.push(action),
  };
  nav.navigateBack(
    {
      canGoBack: () => true,
      canDismiss: () => false,
      back: () => navCalls2.push('back'),
      dismissAll: () => {},
      navigate: (href) => navCalls2.push(href),
      replace: (href) => navCalls2.push(href),
    },
    '/(app)/sites/site-999',
    '/(app)',
    stackNav,
  );
  assert.deepEqual(navCalls2, ['back']);

  // Deleted record route is purged from history
  nav.clearNavigationHistory();
  nav.recordRouteVisit('/(app)/sites');
  nav.recordRouteVisit('/(app)/sites/deleted-id');
  nav.recordRouteVisit('/(app)/expenses', { siteId: 'deleted-id' });
  nav.removeRouteFromHistory('/(app)/sites/deleted-id');
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)/sites', '/(app)/expenses']);
});

test('safePush blocks rapid duplicate pushes to same route while allowing different consecutive routes, and safeGoBack falls back safely', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();

  const pushed = [];
  const router = {
    canGoBack: () => false,
    canDismiss: () => false,
    back: () => pushed.push('back'),
    dismissAll: () => {},
    push: (href) => pushed.push(href),
    navigate: (href) => pushed.push(href),
    replace: (href) => pushed.push(href),
  };

  assert.equal(nav.safePush(router, { pathname: '/(app)/sites/[id]', params: { id: 's1' } }), true);
  assert.equal(nav.safePush(router, { pathname: '/(app)/sites/[id]', params: { id: 's1' } }), false);
  assert.equal(nav.safePush(router, { pathname: '/(app)/sites/[id]', params: { id: 's2' } }), true);
  assert.equal(pushed.length, 2);

  nav.safeGoBack(router, '/(app)/materials/add', '/(app)/materials');
  assert.deepEqual(pushed[2], '/(app)/materials');
});
