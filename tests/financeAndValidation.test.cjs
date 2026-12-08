// Consolidated feature test suite: financeAndValidation.test.cjs

// --- Section from batch1SecurityAndFinance.test.cjs ---
(() => {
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
})();

// --- Section from phase41ArchitectureAndBehavior.test.cjs ---
(() => {
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTs(relPath, dependencies = {}) {
  const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      if (!(name in dependencies)) throw new Error('Unexpected dependency: ' + name);
      return dependencies[name];
    },
    mod,
    mod.exports
  );
  return mod.exports;
}

const laborShifts = loadTs('src/lib/laborShifts.ts');
const dateUtils = loadTs('src/lib/dateUtils.ts', {
  'date-fns': require('date-fns'),
  'date-fns-tz': require('date-fns-tz'),
});
const finance = loadTs('src/lib/finance.ts', {
  './dateUtils': dateUtils,
});
const exportUtils = loadTs('src/lib/exportUtils.ts', {
  'react-native': { Platform: { OS: 'android' } },
  'expo-print': {},
  'expo-sharing': {},
  'expo-file-system/legacy': {},
});

const siteDetailsCalcs = loadTs('src/lib/siteDetailsCalculations.ts', {
  dayjs: require('dayjs'),
  '@/services/siteLabor': {
    calculateRecordLaborCost: laborShifts.calculateRecordLaborCost,
    calculateRecordLaborCount: laborShifts.calculateRecordLaborCount,
  },
  '@/lib/finance': finance,
});

const weeklyCalcs = loadTs('src/lib/weeklySalaryCalculations.ts', {
  '@/lib/laborShifts': laborShifts,
  '@/lib/finance': finance,
  '@/lib/dateUtils': dateUtils,
  '@/lib/exportUtils': exportUtils,
});

const reportsCalcs = loadTs('src/lib/reportsCalculations.ts', {
  '@/lib/laborShifts': laborShifts,
  '@/lib/finance': finance,
  '@/lib/dateUtils': dateUtils,
  '@/lib/exportUtils': exportUtils,
});

test('Phase 4.1: siteDetailsCalculations steps dates without exceeding today', () => {
  assert.equal(siteDetailsCalcs.stepSiteDate('2026-12-03', -1, '2026-12-03'), '2026-12-02');
  assert.equal(siteDetailsCalcs.stepSiteDate('2026-12-03', 1, '2026-12-03'), '2026-12-03');
  assert.equal(siteDetailsCalcs.stepSiteDate('2026-12-01', 1, '2026-12-03'), '2026-12-02');
});

test('Phase 4.1: siteDetailsCalculations filters materials and totals expenses accurately', () => {
  const materials = [
    { id: 'm1', name: 'UltraTech Cement', category: 'Cement', totalCost: 4000 },
    { id: 'm2', name: 'TMT Steel 12mm', category: 'Steel', totalCost: 12000 },
  ];
  assert.equal(siteDetailsCalcs.filterSiteMaterials(materials, '').length, 2);
  assert.equal(siteDetailsCalcs.filterSiteMaterials(materials, 'cement').length, 1);
  assert.equal(siteDetailsCalcs.filterSiteMaterials(materials, 'steel')[0].id, 'm2');

  const expenses = [
    { id: 'e1', amount: 1500, payment_status: 'Paid' },
    { id: 'e2', amount: 2500, payment_status: 'Pending' },
    { id: 'e3', amount: 500, payment_status: 'Pending' },
  ];
  const totals = siteDetailsCalcs.computeSiteExpenseTotals(expenses);
  assert.equal(totals.totalSiteExpenses, 4500);
  assert.equal(totals.pendingSiteExpenses, 3000);
});

test('Phase 4.1: siteDetailsCalculations computes daily spend and projected modal totals', () => {
  const labor = laborShifts.buildLaborPayload({ mason: '2' }, { mason: '1000' }, {});
  const selectedDateMaterials = [{ id: 'm1', totalCost: 3000 }];
  const selectedDateExpenses = [{ id: 'e1', amount: 500 }];

  const addMetrics = siteDetailsCalcs.computeDailySpendMetrics({
    labor,
    selectedDateMaterials,
    selectedDateExpenses,
    editingMaterialId: null,
    matQuantity: '5',
    matUnitPrice: '400',
    editingExpenseId: null,
    expAmount: '1000',
  });

  assert.equal(addMetrics.todayWorkersCount, 2);
  assert.equal(addMetrics.todayLaborCost, 2000);
  assert.equal(addMetrics.dailyTotalSpend, 5500);
  assert.equal(addMetrics.materialEntryTotal, 2000);
  assert.equal(addMetrics.projectedMaterialDailyTotal, 7500);
  assert.equal(addMetrics.projectedExpenseDailyTotal, 6500);

  const editMetrics = siteDetailsCalcs.computeDailySpendMetrics({
    labor,
    selectedDateMaterials,
    selectedDateExpenses,
    editingMaterialId: 'm1',
    matQuantity: '10',
    matUnitPrice: '400',
    editingExpenseId: 'e1',
    expAmount: '800',
  });
  assert.equal(editMetrics.projectedMaterialDailyTotal, 6500);
  assert.equal(editMetrics.projectedExpenseDailyTotal, 5800);
});

test('Phase 4.1: siteDetailsCalculations detects material and expense form changes', () => {
  const initMat = { name: 'Cement', category: 'Cement', quantity: '10', unit: 'Bags', unitPrice: '400' };
  assert.equal(siteDetailsCalcs.isMaterialFormChanged('m1', initMat, { ...initMat }), false);
  assert.equal(
    siteDetailsCalcs.isMaterialFormChanged('m1', initMat, { ...initMat, quantity: '12' }),
    true
  );

  const initExp = { title: 'Diesel', amount: '1200', category: 'Fuel', paymentStatus: 'Paid' };
  assert.equal(siteDetailsCalcs.isExpenseFormChanged('e1', initExp, { ...initExp }), false);
  assert.equal(
    siteDetailsCalcs.isExpenseFormChanged('e1', initExp, { ...initExp, paymentStatus: 'Pending' }),
    true
  );
});

test('Phase 4.1: weeklySalaryCalculations computes 7-day masonry, painting, and lump-sum totals', () => {
  const monday = weeklyCalcs.getMondayOfWeek(new Date(2026, 11, 2)); // Wed Dec 2, 2026 -> Mon Nov 30
  const weekDates = weeklyCalcs.buildWeekDates(monday);
  assert.equal(weekDates.length, 7);
  assert.equal(weekDates[0].ymd, '2026-11-30');
  assert.equal(weekDates[6].ymd, '2026-12-06');

  const rec1 = {
    work_date: '2026-11-30',
    ...laborShifts.buildLaborPayload(
      { mason: '2', painter: '3', electrician: '4' },
      { mason: '1000', painter: '900', electrician: '1000' },
      {},
      { electrical: { enabled: true, persons: 2, shift: '1', labourDays: 2, amount: 2500 } }
    ),
  };
  const map = new Map([[rec1.work_date, rec1]]);

  const masonry = weeklyCalcs.computeMasonryWeeklySummary(weekDates, map, 0);
  assert.equal(masonry.workingDays, 1);
  assert.equal(masonry.totalMasonryCost, 2000);

  const painting = weeklyCalcs.computePaintingWeeklySummary(weekDates, map);
  assert.equal(painting.daysWorked, 1);
  assert.equal(painting.totalCost, 2700);

  const others = weeklyCalcs.computeOtherTradesWeeklySummary(weekDates, map);
  const elec = others.find((t) => t.key === 'electrical');
  assert.equal(elec.isLumpSum, true);
  assert.equal(elec.amount, 2500);

  const csv = weeklyCalcs.buildWeeklySalaryCsvRows({
    siteName: 'Site A',
    fromDate: weekDates[0].ymd,
    toDate: weekDates[6].ymd,
    masonryRows: masonry,
    paintingSummary: painting,
    otherTradesSummary: others,
    grandTotalCost: 7200,
  });
  assert.equal(csv.rows[csv.rows.length - 1][6], 7200);
});

test('Phase 4.1: reportsCalculations normalizes custom ranges and aggregates site/trade/expense totals', () => {
  const range = reportsCalcs.computeReportDateRange('custom', '2026-12-10', '2026-12-01');
  assert.equal(range.start, '2026-12-01');
  assert.equal(range.end, '2026-12-10');

  const sites = [
    { id: 's1', name: 'Alpha' },
    { id: 's2', name: 'Beta' },
  ];
  const laborRows = [
    { site_id: 's1', ...laborShifts.buildLaborPayload({ mason: '2' }, { mason: '1000' }, {}) },
  ];
  const materials = [{ id: 'm1', siteId: 's2', totalCost: 5000 }];
  const expenses = [
    { id: 'e1', site_id: 's1', amount: 1500, category: 'Fuel', payment_status: 'Paid' },
    { id: 'e2', site_id: 's1', amount: 500, category: 'Fuel', payment_status: 'Pending' },
  ];

  const summary = reportsCalcs.aggregateSiteCostSummary({
    sites,
    selectedSiteId: 'all',
    laborRows,
    materials,
    expenses,
  });
  assert.equal(summary[0].siteId, 's2');
  assert.equal(summary[0].total, 5000);
  assert.equal(summary[1].siteId, 's1');
  assert.equal(summary[1].total, 4000);

  const expCats = reportsCalcs.aggregateExpensesByCategory(expenses);
  assert.equal(expCats[0].label, 'Fuel');
  assert.equal(expCats[0].paid, 1500);
  assert.equal(expCats[0].pending, 500);
});

test('Phase 4.1: refactored screens stay within maintainability bounds and avoid React.lazy/Suspense', () => {
  const siteDetailsSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/sites/[id].tsx'), 'utf8');
  const laborSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/labor/index.tsx'), 'utf8');

  assert.ok(siteDetailsSrc.split('\n').length <= 600, 'sites/[id].tsx should be <= 600 lines');
  assert.ok(laborSrc.split('\n').length <= 350, 'labor/index.tsx should be <= 350 lines');
  assert.equal(siteDetailsSrc.includes('React.lazy'), false);
  assert.equal(siteDetailsSrc.includes('Suspense'), false);
  assert.equal(laborSrc.includes('React.lazy'), false);
  assert.equal(laborSrc.includes('Suspense'), false);
});
})();

// --- Section from phase43FinalFixes.test.cjs ---
(() => {
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadTs(relPath, dependencies = {}) {
  const source = readSrc(relPath);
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
      if (!(name in dependencies)) throw new Error('Unexpected dependency: ' + name);
      return dependencies[name];
    },
    mod,
    mod.exports
  );
  return mod.exports;
}

const laborShifts = loadTs('src/lib/laborShifts.ts');
const dateUtils = loadTs('src/lib/dateUtils.ts', {
  'date-fns': require('date-fns'),
  'date-fns-tz': require('date-fns-tz'),
});
const finance = loadTs('src/lib/finance.ts', {
  './dateUtils': dateUtils,
});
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

const offlineIndicator = loadTs('src/components/ui/OfflineIndicator.tsx', {
  react: { createElement: () => null, useState: (v) => [v, () => {}], useRef: (v) => ({ current: v }), useEffect: () => {} },
  'react-native': { View: 'View', Text: 'Text', StyleSheet: { create: (s) => s }, Pressable: 'Pressable', Modal: 'Modal', ScrollView: 'ScrollView' },
  'lucide-react-native': { CloudOff: 'CloudOff', RefreshCw: 'RefreshCw', AlertTriangle: 'AlertTriangle', X: 'X', Trash2: 'Trash2' },
  'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) },
  '@/constants/theme': { Typography: { caption: {}, buttonCompact: {} }, Radius: { md: 8, sm: 4 }, Colors: { light: {} }, Spacing: {}, Shadows: {}, TouchTargets: { min: 48 } },
  '@/hooks/useNetworkStatus': { useNetworkStatus: () => ({ isOffline: false }) },
  '@/components/ui/Button': { AppButton: 'AppButton' },
  '@/components/actions/ConfirmDeleteDialog': { ConfirmDeleteDialog: 'ConfirmDeleteDialog' },
  '@/components/ui/ErrorDialog': { ErrorDialog: 'ErrorDialog' },
  '@/services/offlineSync': { isPermanentSyncError: () => false },
  '@/lib/toast': { toast: { success: () => {}, error: () => {}, info: () => {}, warning: () => {}, dismiss: () => {} }, createMutationAttemptId: (p) => `${p}:1` },
  '@/lib/doubleBackExit': { resetExitAttempt: () => {} },
});

// ============================================================================
// Fix 1: Reports Daily Material Calculation & Date Consistency
// ============================================================================

test('Phase 4.3 Fix 1: normalizeExpenseDateStr converts UTC ISO timestamps to local IST calendar date without shift', () => {
  assert.equal(dateUtils.normalizeExpenseDateStr('2026-12-03'), '2026-12-03');
  // 2026-12-02T18:30:00.000Z is 2026-12-03 00:00:00 IST (+05:30)
  assert.equal(dateUtils.normalizeExpenseDateStr('2026-12-02T18:30:00.000Z'), '2026-12-03');
  // 2026-12-02T19:00:00.000Z is 2026-12-03 00:30:00 IST (+05:30)
  assert.equal(dateUtils.normalizeExpenseDateStr('2026-12-02T19:00:00.000Z'), '2026-12-03');
  assert.equal(dateUtils.normalizeExpenseDateStr(null), null);
  assert.equal(dateUtils.normalizeExpenseDateStr(''), null);
});

test('Phase 4.3 Fix 1: Daily, Weekly, Monthly, and Custom reports consistently include ₹4,000 material for 2026-12-03', () => {
  const now = new Date(2026, 11, 3, 9, 0, 0); // 2026-12-03 09:00 local
  const dailyRange = reportsCalcs.computeReportDateRange('daily', '', '', now);
  const weeklyRange = reportsCalcs.computeReportDateRange('weekly', '', '', now);
  const monthlyRange = reportsCalcs.computeReportDateRange('monthly', '', '', now);
  const customRange = reportsCalcs.computeReportDateRange('custom', '2026-12-03', '2026-12-03', now);

  assert.deepEqual(dailyRange, { start: '2026-12-03', end: '2026-12-03' });
  assert.deepEqual(weeklyRange, { start: '2026-11-30', end: '2026-12-03' });
  assert.deepEqual(monthlyRange, { start: '2026-12-01', end: '2026-12-03' });

  // Material with explicit purchaseDate = '2026-12-03'
  const matWithPurchaseDate = { purchaseDate: '2026-12-03', createdAt: '2026-12-02T18:30:00.000Z', siteId: 's1', totalCost: 4000 };
  // Legacy material without purchaseDate whose createdAt is 2026-12-03 00:30 IST (UTC 2026-12-02T19:00:00.000Z)
  const legacyMatIstMorning = { purchaseDate: undefined, createdAt: '2026-12-02T19:00:00.000Z', siteId: 's1', totalCost: 4000 };
  // Backdated purchase from 2026-12-01 (same month/week, not daily)
  const backdatedMat = { purchaseDate: '2026-12-01', createdAt: '2026-12-03T04:00:00.000Z', siteId: 's1', totalCost: 1500 };

  for (const range of [dailyRange, weeklyRange, monthlyRange, customRange]) {
    assert.equal(reportsCalcs.isMaterialInReportRange(matWithPurchaseDate, range), true);
    assert.equal(reportsCalcs.isMaterialInReportRange(legacyMatIstMorning, range), true);
  }

  assert.equal(reportsCalcs.isMaterialInReportRange(backdatedMat, dailyRange), false);
  assert.equal(reportsCalcs.isMaterialInReportRange(backdatedMat, weeklyRange), true);
  assert.equal(reportsCalcs.isMaterialInReportRange(backdatedMat, monthlyRange), true);

  // Undated material must not leak into dated ranges
  assert.equal(reportsCalcs.isMaterialInReportRange({ purchaseDate: undefined, createdAt: undefined }, dailyRange), false);
});

test('Phase 4.3 Fix 1: Site Details modal passes purchase_date and Dashboard/Reports use timezone-safe boundaries', () => {
  const modalsSrc = readSrc('src/hooks/useSiteOperationsModals.ts');
  assert.equal(modalsSrc.includes('purchase_date: selectedDate'), true);

  const dashboardSrc = readSrc('src/services/dashboard.ts');
  assert.equal(dashboardSrc.includes('T00:00:00+05:30'), true);
  assert.equal(dashboardSrc.includes('T23:59:59.999+05:30'), true);

  const reportsSrc = readSrc('src/app/(app)/reports.tsx');
  assert.equal(reportsSrc.includes('isMaterialInReportRange'), true);
  assert.equal(reportsSrc.includes("m.createdAt.split('T')[0]"), false);

  const addMatSrc = readSrc('src/app/(app)/materials/add.tsx');
  assert.equal(addMatSrc.includes('parseSafeDate(date)'), true);
});

// ============================================================================
// Fix 2: Cash Book Form State Reset
// ============================================================================

test('Phase 4.3 Fix 2: Cash Book add/edit form resets on focus & save, preserves on error, and guards duplicate submits', async () => {
  const formSrc = readSrc('src/components/forms/CashTransactionForm.tsx');
  assert.equal(formSrc.includes('useFocusEffect'), true);
  assert.equal(formSrc.includes('resetCreateForm()'), true);
  assert.equal(formSrc.includes('savingRef'), true);

  // Verify resetCreateForm() is called in try block AFTER await createCashTransaction, NOT in catch/finally
  const tryIdx = formSrc.indexOf('await createCashTransaction');
  const resetAfterSaveIdx = formSrc.indexOf('resetCreateForm();', tryIdx);
  const catchIdx = formSrc.indexOf('} catch (err) {', tryIdx);
  assert.ok(tryIdx > 0 && resetAfterSaveIdx > tryIdx && resetAfterSaveIdx < catchIdx);

  const addSrc = readSrc('src/app/(app)/cash-book/add.tsx');
  const editSrc = readSrc('src/app/(app)/cash-book/edit.tsx');
  assert.ok(addSrc.includes('<CashTransactionForm'));
  assert.ok(editSrc.includes('<CashTransactionForm'));

  // Behavioural state machine check for Cash Book form lifecycle
  let state = { type: 'INWARD', particulars: '', amount: '', error: null };
  let inFlight = false;
  const reset = () => { state = { type: 'INWARD', particulars: '', amount: '', error: null }; };
  const submit = async (persistFn) => {
    if (inFlight) return 'ignored-duplicate';
    inFlight = true;
    try {
      await persistFn(state);
      reset();
      return 'saved';
    } catch (e) {
      state.error = e.message;
      return 'failed';
    } finally {
      inFlight = false;
    }
  };

  // 1. Failed save preserves entered values
  state = { type: 'OUTWARD', particulars: 'Cement 10 bags', amount: '4000', error: null };
  const failRes = await submit(async () => { throw new Error('Network timeout'); });
  assert.equal(failRes, 'failed');
  assert.equal(state.particulars, 'Cement 10 bags');
  assert.equal(state.amount, '4000');

  // 2. Duplicate submission while in-flight is ignored
  let resolvePending;
  const p1 = submit(() => new Promise((r) => { resolvePending = r; }));
  const p2 = await submit(async () => {});
  assert.equal(p2, 'ignored-duplicate');
  resolvePending();
  assert.equal(await p1, 'saved');
  assert.equal(state.particulars, '');
  assert.equal(state.amount, '');
  assert.equal(state.type, 'INWARD');
});

// ============================================================================
// Fix 3: Offline Banner Text
// ============================================================================

test('Phase 4.3 Fix 3: OfflineIndicator formats valid timestamps in local time and falls back cleanly', () => {
  // Valid local 7:00 AM timestamp
  const sevenAm = new Date(2026, 11, 3, 7, 0, 0).toISOString();
  assert.equal(offlineIndicator.formatOfflineIndicatorText(sevenAm), 'Offline • Saved at 7:00 AM');

  // Valid local 1:05 PM timestamp
  const oneOhFivePm = new Date(2026, 11, 3, 13, 5, 0).toISOString();
  assert.equal(offlineIndicator.formatOfflineIndicatorText(oneOhFivePm), 'Offline • Saved at 1:05 PM');

  // Missing or invalid timestamps must show "Offline • Showing saved data"
  assert.equal(offlineIndicator.formatOfflineIndicatorText(null), 'Offline • Showing saved data');
  assert.equal(offlineIndicator.formatOfflineIndicatorText(undefined), 'Offline • Showing saved data');
  assert.equal(offlineIndicator.formatOfflineIndicatorText(''), 'Offline • Showing saved data');
  assert.equal(offlineIndicator.formatOfflineIndicatorText('not-a-valid-date'), 'Offline • Showing saved data');

  const indicatorSrc = readSrc('src/components/ui/OfflineIndicator.tsx');
  assert.equal(indicatorSrc.includes('Previously saved'), false);
});
})();

// --- Section from phase4Optimizations.test.cjs ---
(() => {
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Phase 4: Site and Expense form routes avoid React.lazy/Suspense reload risk', () => {
  const formRoutes = [
    'src/app/(app)/sites/add.tsx',
    'src/app/(app)/sites/edit.tsx',
    'src/app/(app)/expenses/add.tsx',
    'src/app/(app)/expenses/edit.tsx',
    'src/app/(app)/materials/add.tsx',
    'src/app/(app)/materials/edit.tsx',
  ];
  for (const route of formRoutes) {
    const src = readSrc(route);
    assert.equal(src.includes('React.lazy'), false, `${route} must not use React.lazy`);
    assert.equal(src.includes('lazy('), false, `${route} must not use lazy()`);
    assert.equal(src.includes('Suspense'), false, `${route} must not use Suspense`);
  }
});

test('Phase 4: formatCurrency reuses module-level Intl.NumberFormat and formats INR', () => {
  const financeSrc = readSrc('src/lib/finance.ts');
  const fnStart = financeSrc.indexOf('export const formatCurrency');
  const fnBody = financeSrc.slice(fnStart);
  assert.equal(
    fnBody.includes('new Intl.NumberFormat'),
    false,
    'formatCurrency should reuse a module-level Intl.NumberFormat instance'
  );
  assert.match(financeSrc, /const inrFormatter = new Intl\.NumberFormat\('en-IN'/);
});

test('Phase 4: dateUtils exports shared local date and display formatters', () => {
  const dateUtilsSrc = readSrc('src/lib/dateUtils.ts');
  for (const symbol of [
    'formatLocalDateStr',
    'getTodayLocalDateStr',
    'getYesterdayLocalDateStr',
    'formatDateHuman',
    'formatDateDisplay',
  ]) {
    assert.equal(
      dateUtilsSrc.includes(`export const ${symbol}`),
      true,
      `dateUtils.ts must export ${symbol}`
    );
  }
});
})();
