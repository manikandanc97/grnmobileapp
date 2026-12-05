const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTs(relPath, dependencies = {}) {
  const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      if (name in dependencies) return dependencies[name];
      if (name.startsWith('./')) {
        const mapped = '@/' + path.posix.join(path.posix.dirname(relPath.replace(/^src\//, '')), name.slice(2));
        if (mapped in dependencies) return dependencies[mapped];
      }
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports
  );
  return mod.exports;
}

const dateUtils = loadTs('src/lib/dateUtils.ts', {
  'date-fns': require('date-fns'),
  'date-fns-tz': require('date-fns-tz'),
});
const finance = loadTs('src/lib/finance.ts');
const laborShifts = loadTs('src/lib/laborShifts.ts');
const exportUtils = loadTs('src/lib/exportUtils.ts', {
  'react-native': { Platform: { OS: 'android' } },
  'expo-print': {},
  'expo-sharing': {},
  'expo-file-system/legacy': {},
});
const reportsCalcs = loadTs('src/lib/reportsCalculations.ts', {
  '@/lib/laborShifts': laborShifts,
  '@/lib/finance': finance,
  '@/lib/dateUtils': dateUtils,
  '@/lib/exportUtils': exportUtils,
});
const siteDetailsCalcs = loadTs('src/lib/siteDetailsCalculations.ts', {
  dayjs: require('dayjs'),
  '@/services/siteLabor': {
    calculateRecordLaborCost: laborShifts.calculateRecordLaborCost,
    calculateRecordLaborCount: laborShifts.calculateRecordLaborCount,
  },
  '@/lib/finance': finance,
});

// 1. Financial consistency & paise precision
test('Batch 1: resolveMaterialTotalCost preserves explicit 0 and avoids truthiness fallback', () => {
  assert.equal(finance.resolveMaterialTotalCost(0, 5, 400), 0);
  assert.equal(finance.resolveMaterialTotalCost('0', 5, 400), 0);
  assert.equal(finance.resolveMaterialTotalCost(null, 5, 400), 2000);
  assert.equal(finance.resolveMaterialTotalCost(undefined, 5, 400), 2000);
  assert.equal(finance.resolveMaterialTotalCost('', 5, 400), 2000);
  assert.equal(finance.resolveMaterialTotalCost(NaN, 5, 400), 2000);
});

test('Batch 1: calculateMaterialCost handles negative, NaN, and Infinity safely', () => {
  assert.equal(finance.calculateMaterialCost(-5, 100), 0);
  assert.equal(finance.calculateMaterialCost(5, -100), 0);
  assert.equal(finance.calculateMaterialCost(NaN, 100), 0);
  assert.equal(finance.calculateMaterialCost(Infinity, 100), 0);
  assert.equal(finance.calculateMaterialCost(12.345, 99.99), 1234.38);
});

test('Batch 1: paise precision across Budget, Cash Book, Site Details, and Reports', () => {
  const budget = finance.calculateBudgetSummary(1000, 0.1, 0.2, 0.3);
  assert.equal(budget.totalSpent, 0.6);
  assert.equal(budget.remainingBudget, 999.4);

  const overBudget = finance.calculateBudgetSummary(500, 400, 200, 0);
  assert.equal(overBudget.remainingBudget, -100);
  assert.equal(overBudget.status, 'Exceeded');

  const cashBookSvc = loadTs('src/services/cashBook.ts', {
    '@/lib/supabase': { supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } },
    '@/lib/dataSync': { dataSync: { notify: () => {} } },
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/requestCache': { dedupeInFlight: (_k, fn) => fn(), getWithShortTtl: (_k, fn) => fn(), invalidateRequestCache: () => {} },
    '@/services/networkStatus': { isOnline: async () => true, NetworkStatusService: { isOnline: async () => true } },
    '@/services/offlineStorage': { getOfflineCache: async () => null, setOfflineCache: async () => {} },
    '@/services/offlineQueue': { addToOfflineQueue: async () => {} },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  const cashSummary = cashBookSvc.computeCashBookSummaryFromRows([
    { transaction_type: 'INWARD', amount: 100.1 },
    { transaction_type: 'INWARD', amount: 200.2 },
    { transaction_type: 'OUTWARD', amount: 50.1 },
  ]);
  assert.equal(cashSummary.totalInward, 300.3);
  assert.equal(cashSummary.cashOnHand, 250.2);

  const expTotals = siteDetailsCalcs.computeSiteExpenseTotals([
    { id: 'e1', amount: 100.1, payment_status: 'Paid' },
    { id: 'e2', amount: 200.2, payment_status: 'Pending' },
  ]);
  assert.equal(expTotals.totalSiteExpenses, 300.3);
  assert.equal(expTotals.pendingSiteExpenses, 200.2);

  const repSummary = reportsCalcs.aggregateSiteCostSummary({
    sites: [{ id: 's1', name: 'Site 1' }],
    selectedSiteId: 'all',
    laborRows: [{ id: 'l1', site_id: 's1', work_date: '2026-12-05', mason_count: 1, mason_rate: 0.1 }],
    materials: [{ id: 'm1', siteId: 's1', totalCost: 0.2 }],
    expenses: [{ id: 'e1', site_id: 's1', amount: 0.3 }],
  });
  assert.equal(repSummary[0].total, 0.6);
});

test('Batch 1: Dashboard and Reports reconcile identically including total_cost=0 materials', async () => {
  const userId = '32f585e5-8ded-4834-a867-42dc5ef262f0';
  const today = dateUtils.formatLocalYMD ? dateUtils.formatLocalYMD(new Date()) : new Date().toISOString().slice(0, 10);
  const sites = [{ id: 's1', name: 'Site 1', status: 'In Progress', deleted_at: null }];
  const materials = [
    { id: 'm1', site_id: 's1', total_cost: 0, quantity: 5, unit_price: 400, purchase_date: today, created_at: `${today}T08:00:00Z`, deleted_at: null },
    { id: 'm2', site_id: 's1', total_cost: 1200.15, quantity: 2, unit_price: 600.08, purchase_date: today, created_at: `${today}T08:00:00Z`, deleted_at: null },
  ];
  const expenses = [{ id: 'e1', site_id: 's1', amount: 300.25, expense_date: today, deleted_at: null }];
  const labor = [{ id: 'l1', site_id: 's1', work_date: today, mason_count: 2, mason_rate: 800 }];

  const supabaseMock = {
    auth: { getSession: async () => ({ data: { session: { user: { id: userId } } } }) },
    from: (table) => {
      const chain = {
        select: () => chain,
        is: () => chain,
        gte: () => chain,
        lte: () => chain,
        then: (res) => {
          const map = { expenses, materials, site_labor_daily: labor };
          return Promise.resolve({ data: map[table] || [], error: null }).then(res);
        },
      };
      return chain;
    },
  };

  const requestCache = loadTs('src/lib/requestCache.ts');
  const dashboardSvc = loadTs('src/services/dashboard.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@/types/dashboard': {},
    '@/services/siteLabor': {
      calculateRecordLaborCount: laborShifts.calculateRecordLaborCount,
      calculateRecordLaborCost: laborShifts.calculateRecordLaborCost,
    },
    './offlineStorage': { offlineStorage: { get: async () => null, set: async () => {} } },
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    './sites': { formatDatabaseError: (e) => String(e), getSitesWithCache: async () => ({ data: sites }) },
    '@/lib/dataSync': { dataSync: { isStale: () => false, markFresh: () => {}, clearStale: () => {} } },
    '@/lib/requestCache': requestCache,
    '@/lib/finance': finance,
  });

  const dash = await dashboardSvc.getDashboardMetrics('today', userId);
  assert.equal(dash.materialCost, 1200.15);
  assert.equal(dash.thisMonthExpenses, 300.25);
  assert.equal(dash.laborCost, 1600);
  assert.equal(dash.siteBreakdown[0].totalCost, 3100.4);

  const budget = finance.calculateBudgetSummary(10000, dash.materialCost, dash.laborCost, dash.thisMonthExpenses);
  assert.equal(budget.totalSpent, 3100.4);
});

// 2. SecureStore auth storage & migration
test('Batch 1: SecureAuthStorage chunks large sessions, migrates idempotently, and handles failures safely', async () => {
  const secureMap = new Map();
  const asyncMap = new Map();

  const mockSecure = {
    getItemAsync: async (k) => (secureMap.has(k) ? secureMap.get(k) : null),
    setItemAsync: async (k, v) => { secureMap.set(k, v); },
    deleteItemAsync: async (k) => { secureMap.delete(k); },
  };
  const mockAsync = {
    getItem: async (k) => (asyncMap.has(k) ? asyncMap.get(k) : null),
    removeItem: async (k) => { asyncMap.delete(k); },
  };

  const { createSecureAuthStorage } = loadTs('src/lib/secureAuthStorage.ts', {
    '@react-native-async-storage/async-storage': mockAsync,
    'expo-secure-store': { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1 },
  });

  const storage = createSecureAuthStorage({ secureStore: mockSecure, asyncStorage: mockAsync });
  const largeSession = JSON.stringify({ access_token: 'x'.repeat(3900), refresh_token: 'r'.repeat(400), user: { id: 'u1' } });

  // Seed legacy AsyncStorage
  asyncMap.set('sb-test-auth-token', largeSession);

  // First read migrates to chunked SecureStore and removes legacy AsyncStorage
  const migrated = await storage.getItem('sb-test-auth-token');
  assert.equal(migrated, largeSession);
  assert.equal(asyncMap.has('sb-test-auth-token'), false);
  assert.ok(secureMap.has('sb-test-auth-token__meta'));
  assert.ok(secureMap.has('sb-test-auth-token__chunk_2'));

  // Subsequent read comes from SecureStore
  const secondRead = await storage.getItem('sb-test-auth-token');
  assert.equal(secondRead, largeSession);

  // Interrupted/failing SecureStore migration must NOT delete legacy AsyncStorage
  secureMap.clear();
  asyncMap.set('sb-test-auth-token', largeSession);
  const failingStorage = createSecureAuthStorage({
    secureStore: {
      ...mockSecure,
      setItemAsync: async () => { throw new Error('Keystore locked'); },
    },
    asyncStorage: mockAsync,
  });
  const readOnFail = await failingStorage.getItem('sb-test-auth-token');
  assert.equal(readOnFail, largeSession);
  assert.equal(asyncMap.has('sb-test-auth-token'), true);

  // Logout removes both SecureStore and AsyncStorage
  await storage.removeItem('sb-test-auth-token');
  assert.equal(secureMap.size, 0);
  assert.equal(asyncMap.size, 0);
});

// 3. Android backup exclusion config plugin
test('Batch 1: withAndroidBackupDisabled sets allowBackup=false and writes exclusion XML rules', async () => {
  const plugin = require(path.join(ROOT, 'plugins/withAndroidBackupDisabled.js'));
  const appConfigFn = require(path.join(ROOT, 'app.config.js'));
  const resolved = appConfigFn({ config: { plugins: [] } });
  assert.ok(resolved.plugins.includes('expo-secure-store'));
  assert.ok(resolved.plugins.includes('./plugins/withAndroidBackupDisabled'));

  const manifestObj = {
    manifest: {
      $: {},
      application: [{ $: { 'android:allowBackup': 'true' } }],
    },
  };
  let capturedManifestMod = null;
  let capturedDangerousMod = null;

  // Verify plugin structure by invoking withAndroidManifest / withDangerousMod via expo/config-plugins
  const configPlugins = require('expo/config-plugins');
  const origWithManifest = configPlugins.withAndroidManifest;
  const origWithDangerous = configPlugins.withDangerousMod;
  configPlugins.withAndroidManifest = (cfg, fn) => { capturedManifestMod = fn; return cfg; };
  configPlugins.withDangerousMod = (cfg, pair) => { capturedDangerousMod = pair; return cfg; };
  try {
    // Re-require fresh so it binds mocked helpers
    delete require.cache[require.resolve(path.join(ROOT, 'plugins/withAndroidBackupDisabled.js'))];
    const freshPlugin = require(path.join(ROOT, 'plugins/withAndroidBackupDisabled.js'));
    freshPlugin({});
    assert.ok(capturedManifestMod);
    assert.equal(capturedDangerousMod[0], 'android');
    const modResult = capturedManifestMod({ modResults: manifestObj });
    const appAttrs = modResult.modResults.manifest.application[0].$;
    assert.equal(appAttrs['android:allowBackup'], 'false');
    assert.equal(appAttrs['android:fullBackupContent'], '@xml/grn_backup_rules');
    assert.equal(appAttrs['android:dataExtractionRules'], '@xml/grn_data_extraction_rules');
    assert.ok(appAttrs['tools:replace'].includes('android:allowBackup'));
  } finally {
    configPlugins.withAndroidManifest = origWithManifest;
    configPlugins.withDangerousMod = origWithDangerous;
    delete require.cache[require.resolve(path.join(ROOT, 'plugins/withAndroidBackupDisabled.js'))];
  }
});

// 4. App Lock security & lifecycle
test('Batch 1: AppLockProvider shouldLockOnForeground prevents biometric loop and enforces timeouts', () => {
  const stateMachine = loadTs('src/services/appLockStateMachine.ts', {
    'react-native': {},
  });
  const { shouldLockOnForeground } = loadTs('src/providers/AppLockProvider.tsx', {
    react: require('react'),
    'react-native': { AppState: { currentState: 'active' }, StyleSheet: { create: (s) => s, absoluteFill: {} }, View: 'View', Text: 'Text' },
    './AuthProvider': { useAuth: () => ({ session: null, loading: false, signOut: async () => {} }) },
    '@/services/appLock': { appLockService: {}, AppLockSettingsError: class extends Error {}, getTimeoutMs: (t) => (t === '1 min' ? 60000 : 0) },
    '@/services/appLockStateMachine': stateMachine,
    '@/constants/theme': { Colors: { light: {} }, Spacing: {}, Typography: {} },
    '@/components/brand/BrandMark': { BrandMark: 'BrandMark' },
    '@/components/brand/StartupScreen': { StartupScreen: 'StartupScreen' },
    '@/components/ui/Button': { Button: 'Button' },
  });

  // Does not re-lock during active biometric prompt (Immediately loop guard)
  assert.equal(shouldLockOnForeground({
    prevAppState: 'inactive',
    nextAppState: 'active',
    backgroundedAt: 1000,
    now: 2000,
    timeout: 'Immediately',
    isAuthenticating: true,
    isCurrentlyLocked: false,
    lastUnlockedAt: 0,
  }), false);

  // Does not re-lock within 1s cooldown of unlocking
  assert.equal(shouldLockOnForeground({
    prevAppState: 'inactive',
    nextAppState: 'active',
    backgroundedAt: 1000,
    now: 1500,
    timeout: 'Immediately',
    isAuthenticating: false,
    isCurrentlyLocked: false,
    lastUnlockedAt: 1200,
  }), false);

  // Locks after Immediate timeout when genuinely backgrounded
  assert.equal(shouldLockOnForeground({
    prevAppState: 'background',
    nextAppState: 'active',
    backgroundedAt: 1000,
    now: 5000,
    timeout: 'Immediately',
    isAuthenticating: false,
    isCurrentlyLocked: false,
    lastUnlockedAt: 0,
  }), true);

  // Respects 1 min timeout
  assert.equal(shouldLockOnForeground({
    prevAppState: 'background',
    nextAppState: 'active',
    backgroundedAt: 1000,
    now: 30000,
    timeout: '1 min',
    isAuthenticating: false,
    isCurrentlyLocked: false,
    lastUnlockedAt: 0,
  }), false);
  assert.equal(shouldLockOnForeground({
    prevAppState: 'background',
    nextAppState: 'active',
    backgroundedAt: 1000,
    now: 62000,
    timeout: '1 min',
    isAuthenticating: false,
    isCurrentlyLocked: false,
    lastUnlockedAt: 0,
  }), true);
});

test('Batch 1: appLockService handles unavailable biometrics, user cancel, and non-biometric fallback safely', async () => {
  let enrolledLevel = 0;
  let authRes = { success: false, error: 'user_cancel' };

  const stateMachine = loadTs('src/services/appLockStateMachine.ts', { 'react-native': {} });
  const { appLockService } = loadTs('src/services/appLock.ts', {
    '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => {} },
    '@/services/appLockStateMachine': stateMachine,
    'expo-local-authentication': {
      SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
      getEnrolledLevelAsync: async () => enrolledLevel,
      hasHardwareAsync: async () => false,
      isEnrolledAsync: async () => false,
      authenticateAsync: async () => authRes,
    },
  });

  // SecurityLevel.NONE refuses unlock
  const noneRes = await appLockService.authenticate({ allowBiometric: true });
  assert.equal(noneRes.success, false);
  assert.equal(noneRes.unavailable, true);

  // Device PIN enrolled + allowBiometric=false still prompts OS auth (never auto-unlocks)
  enrolledLevel = 1;
  authRes = { success: false, error: 'user_cancel' };
  const cancelRes = await appLockService.authenticate({ allowBiometric: false });
  assert.equal(cancelRes.success, false);
  assert.equal(cancelRes.cancelled, true);

  authRes = { success: true };
  const passRes = await appLockService.authenticate({ allowBiometric: false });
  assert.equal(passRes.success, true);
});
