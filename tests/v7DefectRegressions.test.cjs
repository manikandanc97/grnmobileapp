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

test('More bottom-tab root-selection policy resets Profile/About/Notifications opened from Home or More', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');

  for (const nestedScreen of ['profile', 'about', 'notifications']) {
    nav.clearNavigationHistory();
    nav.recordRouteVisit('/(app)');
    nav.recordRouteVisit(`/(app)/more/${nestedScreen}`);

    // Back from nested More screen opened via Home returns to Home
    const backRouter = createMockRouter({ canGoBack: true, canDismiss: true });
    nav.navigateBack(backRouter, `/more/${nestedScreen}`, '/(app)/more');
    assert.deepEqual(backRouter.calls, [
      { type: 'dismissAll' },
      { type: 'navigate', href: '/(app)' },
    ]);

    // Tapping More from Home when More stack still retains nestedScreen at index 0 resets to more/index
    let preventedFromHome = false;
    const dispatchesFromHome = [];
    const handledFromHome = nav.handleMoreTabPress(
      { preventDefault: () => { preventedFromHome = true; } },
      {
        getState: () => ({
          index: 0,
          routes: [
            { name: 'index' },
            { name: 'sites' },
            { name: 'reports' },
            {
              name: 'more',
              state: {
                key: 'more-stack-key',
                index: 0,
                routes: [{ name: nestedScreen }],
              },
            },
          ],
        }),
        dispatch: (action) => dispatchesFromHome.push(action),
      },
      '/(app)',
    );

    assert.equal(handledFromHome, true);
    assert.equal(preventedFromHome, true);
    assert.deepEqual(dispatchesFromHome, [
      {
        type: 'RESET',
        target: 'more-stack-key',
        payload: { index: 0, routes: [{ name: 'index' }] },
      },
      {
        type: 'JUMP_TO',
        payload: { name: 'more' },
      },
    ]);

    // Tapping More while active on More -> nestedScreen resets stack to more/index
    let preventedActive = false;
    const dispatchesActive = [];
    const handledActive = nav.handleMoreTabPress(
      { preventDefault: () => { preventedActive = true; } },
      {
        getState: () => ({
          index: 3,
          routes: [
            { name: 'index' },
            { name: 'sites' },
            { name: 'reports' },
            {
              name: 'more',
              state: {
                key: 'more-stack-key',
                index: 1,
                routes: [{ name: 'index' }, { name: nestedScreen }],
              },
            },
          ],
        }),
        dispatch: (action) => dispatchesActive.push(action),
      },
      `/(app)/more/${nestedScreen}`,
    );

    assert.equal(handledActive, true);
    assert.equal(preventedActive, true);
    assert.deepEqual(dispatchesActive, [
      {
        type: 'RESET',
        target: 'more-stack-key',
        payload: { index: 0, routes: [{ name: 'index' }] },
      },
    ]);
  }
});

test('More -> hidden module routes -> More/Back preserves Back history and lands on More root', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  const hiddenRoutes = [
    { path: '/(app)/labor/weekly', tab: 'labor' },
    { path: '/(app)/materials', tab: 'materials' },
    { path: '/(app)/expenses', tab: 'expenses' },
    { path: '/(app)/cash-book', tab: 'cash-book' },
    { path: '/(app)/search', tab: 'search' },
    { path: '/(app)/settings', tab: 'settings' },
  ];

  for (const target of hiddenRoutes) {
    nav.clearNavigationHistory();
    nav.recordRouteVisit('/(app)/more');
    nav.recordRouteVisit(target.path);

    // Back from hidden module returns to More
    const backRouter = createMockRouter({ canGoBack: false, canDismiss: false });
    nav.navigateBack(backRouter, target.path, '/(app)/more');
    assert.deepEqual(backRouter.calls, [{ type: 'navigate', href: '/(app)/more' }]);

    // Tapping More tab when already at more/index is a clean pass-through
    let prevented = false;
    const handled = nav.handleMoreTabPress(
      { preventDefault: () => { prevented = true; } },
      {
        getState: () => ({
          index: 4,
          routes: [
            { name: 'index' },
            { name: 'sites' },
            { name: 'reports' },
            {
              name: 'more',
              state: {
                key: 'more-stack-key',
                index: 0,
                routes: [{ name: 'index' }],
              },
            },
            { name: target.tab },
          ],
        }),
      },
      target.path,
    );
    assert.equal(handled, false);
    assert.equal(prevented, false);
  }
});

test('Reports and Home tab press handlers clear stale state without dropping valid cross-module history', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();
  nav.recordRouteVisit('/(app)');
  nav.recordRouteVisit('/(app)/sites/site-1', { from: 'home' });
  nav.recordRouteVisit('/(app)/reports', { siteId: 'site-1' });

  let clearedParams = null;
  nav.handleReportsTabPress({
    setParams: (params) => {
      clearedParams = params;
    },
  });
  assert.deepEqual(clearedParams, { siteId: undefined });

  nav.handleHomeTabPress();
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)']);
});

test('Profile screen wires verified Account ID via resolveVerifiedUserId with copy and account-switch clearing', () => {
  const profileSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/more/profile.tsx'), 'utf8');
  assert.match(profileSrc, /resolveVerifiedUserId\(supabase,\s*session\)/);
  assert.match(profileSrc, /selectActiveVerifiedUserId\(verifiedUserId,\s*session\)/);
  assert.match(profileSrc, /title="Account Information"/);
  assert.match(profileSrc, /title="Account ID"/);
  assert.match(profileSrc, /Clipboard\.setStringAsync\(activeVerifiedUserId\)/);
  assert.match(profileSrc, /accessibilityLabel="Copy Account ID"/);
  assert.match(profileSrc, /identityRequestSeqRef\.current/);
  assert.match(profileSrc, /activeSessionUserIdRef\.current !== sessionUserId/);
  assert.doesNotMatch(profileSrc, /access_token|refresh_token/);
});

test('Sites, Expenses, and Cash Book empty states distinguish search/filters from empty datasets', () => {
  const sitesSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/sites/index.tsx'), 'utf8');
  assert.match(sitesSrc, /No sites added yet/);
  assert.match(sitesSrc, /No matching sites found/);
  assert.match(sitesSrc, /No sites match the selected filters/);
  assert.doesNotMatch(sitesSrc, /title=\{sites\.length === 0 \? 'No sites added yet'/);

  const expensesSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/expenses/index.tsx'), 'utf8');
  assert.match(expensesSrc, /No matching expenses found/);
  assert.match(expensesSrc, /No expenses match the selected filters/);
  assert.doesNotMatch(expensesSrc, /title=\{expenses\.length === 0 \? "No expenses found"/);

  const cashBookSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/cash-book/index.tsx'), 'utf8');
  assert.match(cashBookSrc, /No matching transactions found/);
  assert.match(cashBookSrc, /No transactions match the selected filters/);
  assert.match(cashBookSrc, /Clear Filters/);
});

test('Android permission cleanup blocks RECORD_AUDIO, USE_BIOMETRIC, and USE_FINGERPRINT', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  const imagePickerPlugin = appJson.expo.plugins.find(
    (entry) => Array.isArray(entry) && entry[0] === 'expo-image-picker',
  );
  assert.ok(imagePickerPlugin, 'Expected expo-image-picker plugin entry in app.json');
  assert.equal(imagePickerPlugin[1].microphonePermission, false);

  const appConfigFn = require(path.join(ROOT, 'app.config.js'));
  for (const profile of ['development', 'preview', 'production', 'production-apk']) {
    process.env.EAS_BUILD_PROFILE = profile;
    const resolved = appConfigFn({ config: appJson.expo });
    assert.ok(
      resolved.android.blockedPermissions.includes('android.permission.USE_BIOMETRIC'),
      `Expected USE_BIOMETRIC blocked for ${profile}`,
    );
    assert.ok(
      resolved.android.blockedPermissions.includes('android.permission.USE_FINGERPRINT'),
      `Expected USE_FINGERPRINT blocked for ${profile}`,
    );
  }
  delete process.env.EAS_BUILD_PROFILE;
});

test('Pre-parse deepLinkGuard neutralizes malformed percent-encoded inputs while preserving valid deep links', () => {
  const guard = loadTs('src/lib/deepLinkGuard.ts');

  // Valid deep links and query params pass through unchanged
  assert.equal(guard.sanitizeIncomingDeepLinkPath('/(app)/sites/123?from=home'), '/(app)/sites/123?from=home');
  assert.equal(
    guard.sanitizeIncomingDeepLinkPath('grnconstruction://sites?filter=In%20Progress'),
    'grnconstruction://sites?filter=In%20Progress',
  );
  assert.equal(
    guard.sanitizeIncomingDeepLinkPath('grnconstruction://auth/callback?code=abc123&state=xyz#token=ok'),
    'grnconstruction://auth/callback?code=abc123&state=xyz#token=ok',
  );

  // Bounded malformed percent-encoded inputs are neutralized before query-string/decode-uri-component
  assert.equal(guard.sanitizeIncomingDeepLinkPath('/(app)/sites?q=%E0%A4%A'), '/(app)/sites');
  assert.equal(guard.sanitizeIncomingDeepLinkPath('/(app)/sites?q=%FE%FF%C0%AF'), '/(app)/sites');
  assert.equal(guard.sanitizeIncomingDeepLinkPath('/(app)/sites?q=%C2'), '/(app)/sites');
  assert.equal(guard.sanitizeIncomingDeepLinkPath('/(app)/sites/%E0%A4%A'), '/');
  assert.equal(guard.sanitizeIncomingDeepLinkPath(`/(app)/sites?q=${'%20'.repeat(70)}`), '/(app)/sites');
  assert.equal(guard.sanitizeIncomingDeepLinkPath(`/${'a'.repeat(5000)}`), '/');

  const nativeIntentSrc = fs.readFileSync(path.join(ROOT, 'src/app/+native-intent.tsx'), 'utf8');
  assert.match(nativeIntentSrc, /sanitizeIncomingDeepLinkPath/);
});
