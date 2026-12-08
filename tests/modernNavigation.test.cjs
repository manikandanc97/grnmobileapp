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

test('Bottom navigation exposes exactly 4 primary tabs (Home, Sites, Reports, More) and keeps module routes hidden', () => {
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/_layout.tsx'), 'utf8');

  const tabScreens = [...layoutSrc.matchAll(/<Tabs\.Screen[\s\S]*?\/>/g)].map((m) => m[0]);
  const visibleTabs = tabScreens.filter((block) => !block.includes('href: null'));
  const hiddenTabs = tabScreens.filter((block) => block.includes('href: null'));

  assert.equal(visibleTabs.length, 4, 'Expected exactly 4 visible bottom tabs');
  assert.ok(visibleTabs[0].includes('name="index"') && visibleTabs[0].includes("title: 'Home'"));
  assert.ok(visibleTabs[1].includes('name="sites"') && visibleTabs[1].includes("title: 'Sites'"));
  assert.ok(visibleTabs[2].includes('name="reports"') && visibleTabs[2].includes("title: 'Reports'"));
  assert.ok(visibleTabs[3].includes('name="more"') && visibleTabs[3].includes("title: 'More'"));

  const hiddenNames = hiddenTabs.map((b) => {
    const match = b.match(/name="([^"]+)"/);
    return match ? match[1] : '';
  });
  for (const requiredHidden of ['settings', 'materials', 'labor', 'expenses', 'cash-book', 'search']) {
    assert.ok(hiddenNames.includes(requiredHidden), `Expected hidden route ${requiredHidden}`);
  }

  assert.match(layoutSrc, /size=\{24\}/);
  assert.match(layoutSrc, /strokeWidth=\{2\}/);
  assert.match(layoutSrc, /Colors\.light\.selectedBg/);
  assert.match(layoutSrc, /AccountSheetProvider/);
  assert.doesNotMatch(layoutSrc, /DrawerProvider/);
});

test('Top header shows BrandMark, Notification Bell, and ProfileAvatarButton without hamburger menu', () => {
  const headerSrc = fs.readFileSync(path.join(ROOT, 'src/components/dashboard/HomeHeader.tsx'), 'utf8');
  assert.match(headerSrc, /BrandMark/);
  assert.match(headerSrc, /Bell/);
  assert.match(headerSrc, /ProfileAvatarButton/);
  assert.match(headerSrc, /TouchTargets\.min/);
  assert.doesNotMatch(headerSrc, /Menu|useDrawer|openDrawer/);

  const avatarBtnSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/ProfileAvatarButton.tsx'), 'utf8');
  assert.match(avatarBtnSrc, /useAccountSheet/);
  assert.match(avatarBtnSrc, /openAccountSheet/);
  assert.match(avatarBtnSrc, /TouchTargets\.min/);
});

test('AccountBottomSheet consolidates My Profile, direct App Lock controls, About GRN, Sign Out, and version without Settings page link', () => {
  const sheetSrc = fs.readFileSync(path.join(ROOT, 'src/components/account/AccountBottomSheet.tsx'), 'utf8');
  assert.match(sheetSrc, /BottomSheetModal/);
  assert.match(sheetSrc, /title="My Account"/);
  assert.match(sheetSrc, /getUserDisplayProfile/);
  assert.match(sheetSrc, /title="My Profile"/);
  assert.match(sheetSrc, /\/\(app\)\/more\/profile/);

  // Direct App Lock integration (no separate Settings navigation)
  assert.match(sheetSrc, /useAppLock/);
  assert.match(sheetSrc, /title="App Lock"/);
  assert.match(sheetSrc, /subtitle="Biometric protection"/);
  assert.match(sheetSrc, /<Switch/);
  assert.match(sheetSrc, /lockOpInFlightRef\.current \|\| isUpdatingSettings/);
  assert.match(sheetSrc, /result\.cancelled \? 'Authentication Cancelled' : 'Authentication Required'/);
  assert.match(sheetSrc, /Biometrics Unavailable/);
  assert.match(sheetSrc, /title="Biometric Authentication"/);
  assert.match(sheetSrc, /title="Auto Lock"/);
  assert.doesNotMatch(sheetSrc, /\/\(app\)\/settings/);
  assert.doesNotMatch(sheetSrc, /title="Settings"/);

  assert.match(sheetSrc, /title="About GRN"/);
  assert.match(sheetSrc, /\/\(app\)\/more\/about/);
  assert.match(sheetSrc, /title="Sign Out"/);
  assert.match(sheetSrc, /Constants\.expoConfig\?\.version/);

  // Must close sheet before navigating
  assert.match(sheetSrc, /onClose\(\);\s*if \(normalizedCurrent && normalizedCurrent === normalizedTarget\) \{\s*return;\s*\}\s*(router\.push|safePush)/);

  // BottomSheetModal handles hardware back via onRequestClose
  const modalSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/BottomSheetModal.tsx'), 'utf8');
  assert.match(modalSrc, /onRequestClose=\{onClose\}/);
});

test('Legacy Settings route is a minimal compatibility redirect without duplicate Settings UI', () => {
  const settingsSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/settings.tsx'), 'utf8');
  assert.match(settingsSrc, /Redirect href="\/\(app\)"/);
  assert.match(settingsSrc, /openAccountSheet/);
  assert.doesNotMatch(settingsSrc, /SettingsGroup|SettingsRow|Switch|SignOutConfirmDialog/);

  const moreSettingsSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/more/settings.tsx'), 'utf8');
  assert.match(moreSettingsSrc, /Redirect/);
});

test('AccountSheetProvider guards duplicate sign-out requests, renders ErrorDialog, and passes pending offline count to SignOutConfirmDialog', () => {
  const providerSrc = fs.readFileSync(path.join(ROOT, 'src/providers/AccountSheetProvider.tsx'), 'utf8');
  assert.match(providerSrc, /signingOutRef\.current/);
  assert.match(providerSrc, /pendingOfflineCount=\{pendingOfflineCount\}/);
  assert.match(providerSrc, /'account-signout-err'/);
  assert.match(providerSrc, /<ErrorDialog/);

  const dialogSrc = fs.readFileSync(path.join(ROOT, 'src/components/auth/SignOutConfirmDialog.tsx'), 'utf8');
  assert.match(dialogSrc, /pendingOfflineCount > 0/);
  assert.match(dialogSrc, /unsynchronized offline change/);
});

test('More screen restores complete old-sidebar business parity (Labour Attendance, Weekly Salary, Materials, Expenses, Accounts, Smart Search, Data Sync)', () => {
  const moreSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/more/index.tsx'), 'utf8');
  assert.match(moreSrc, /title="More"/);
  assert.match(moreSrc, /subtitle="Manage your construction operations"/);
  assert.match(moreSrc, /title="Business Operations"/);
  assert.match(moreSrc, /title="Labour Attendance"/);
  assert.match(moreSrc, /\/\(app\)\/labor/);
  assert.match(moreSrc, /title="Weekly Salary"/);
  assert.match(moreSrc, /\/\(app\)\/labor\/weekly/);
  assert.match(moreSrc, /title="Materials"/);
  assert.match(moreSrc, /\/\(app\)\/materials/);
  assert.match(moreSrc, /title="Expenses"/);
  assert.match(moreSrc, /\/\(app\)\/expenses/);
  assert.match(moreSrc, /title="Finance"/);
  assert.match(moreSrc, /title="Accounts"/);
  assert.match(moreSrc, /subtitle="Ledger & Cash Book"/);
  assert.match(moreSrc, /\/\(app\)\/cash-book/);
  assert.match(moreSrc, /title="Tools"/);
  assert.match(moreSrc, /title="Smart Search"/);
  assert.match(moreSrc, /\/\(app\)\/search/);
  assert.match(moreSrc, /title="Data Synchronization"/);
  assert.doesNotMatch(moreSrc, /Sign Out|title="Settings"|title="Dashboard"|title="Sites"|title="Reports"/);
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
  assert.deepEqual(dispatched, [{ type: 'POP_TO_TOP' }]);
  assert.deepEqual(navCalls2, ['/(app)']);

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
