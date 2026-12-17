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

test('Notifications opened from Home returns cleanly via navigateBack', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  nav.clearNavigationHistory();
  nav.recordRouteVisit('/(app)');
  nav.recordRouteVisit('/(app)/more/notifications');

  const backRouter = createMockRouter({ canGoBack: true, canDismiss: true });
  nav.navigateBack(backRouter, '/(app)/more/notifications', '/(app)');
  assert.deepEqual(backRouter.calls, [{ type: 'back' }]);
});

test('Hidden module routes opened from Home preserve Back history', () => {
  const nav = loadTs('src/lib/navigationHistory.ts');
  const hiddenRoutes = [
    '/(app)/labor/weekly',
    '/(app)/materials',
    '/(app)/expenses',
    '/(app)/search',
  ];

  for (const routePath of hiddenRoutes) {
    nav.clearNavigationHistory();
    nav.recordRouteVisit('/(app)');
    nav.recordRouteVisit(routePath);

    const backRouter = createMockRouter({ canGoBack: false, canDismiss: false });
    nav.navigateBack(backRouter, routePath, '/(app)');
    assert.deepEqual(backRouter.calls, [{ type: 'navigate', href: '/(app)' }]);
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

  // When Tabs state has no stale siteId on reports, setParams must not be dispatched
  let setParamsCalledWhenClean = false;
  let navigateCalledWhenClean = false;
  nav.handleReportsTabPress({
    getState: () => ({ index: 0, routes: [{ name: 'index' }, { name: 'reports' }] }),
    setParams: () => {
      setParamsCalledWhenClean = true;
    },
    navigate: () => {
      navigateCalledWhenClean = true;
    },
  });
  assert.equal(setParamsCalledWhenClean, false);
  assert.equal(navigateCalledWhenClean, false);

  // When Tabs state has a stale siteId on reports, navigate clears it without SET_PARAMS
  let setParamsCalledWhenStale = false;
  let navigatedArgs = null;
  nav.handleReportsTabPress({
    getState: () => ({
      index: 0,
      routes: [{ name: 'index' }, { name: 'reports', params: { siteId: 'site-1' } }],
    }),
    setParams: () => {
      setParamsCalledWhenStale = true;
    },
    navigate: (name, params) => {
      navigatedArgs = { name, params };
    },
  });
  assert.equal(setParamsCalledWhenStale, false);
  assert.deepEqual(navigatedArgs, { name: 'reports', params: { siteId: undefined } });

  nav.handleHomeTabPress();
  assert.deepEqual(nav.getNavigationHistorySnapshot(), ['/(app)']);
});

test('AccountBottomSheet displays verified profile details without exposing tokens', () => {
  const sheetSrc = fs.readFileSync(path.join(ROOT, 'src/components/account/AccountBottomSheet.tsx'), 'utf8');
  assert.match(sheetSrc, /getUserDisplayProfile/);
  assert.match(sheetSrc, /title="Edit Profile"/);
  assert.doesNotMatch(sheetSrc, /access_token|refresh_token/);
});

test('Sites, Expenses, and SiteAccounts empty states distinguish search/filters from empty datasets', () => {
  const sitesSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/(tabs)/sites.tsx'), 'utf8');
  assert.match(sitesSrc, /No sites added yet/);
  assert.match(sitesSrc, /No matching sites found/);
  assert.match(sitesSrc, /No sites match the selected filters/);
  assert.doesNotMatch(sitesSrc, /title=\{sites\.length === 0 \? 'No sites added yet'/);

  const expensesSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/expenses/index.tsx'), 'utf8');
  assert.match(expensesSrc, /No matching expenses found/);
  assert.match(expensesSrc, /No expenses match the selected filters/);
  assert.doesNotMatch(expensesSrc, /title=\{expenses\.length === 0 \? "No expenses found"/);

  const accountsTabSrc = fs.readFileSync(path.join(ROOT, 'src/components/sites/details/SiteAccountsTab.tsx'), 'utf8');
  assert.match(accountsTabSrc, /No account entries yet/);
  assert.match(accountsTabSrc, /No matching transactions/);
  assert.match(accountsTabSrc, /Reset Filters/);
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
