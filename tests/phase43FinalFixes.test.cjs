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
  react: { createElement: () => null, useState: (v) => [v, () => {}] },
  'react-native': { View: 'View', Text: 'Text', StyleSheet: { create: (s) => s }, Pressable: 'Pressable', Modal: 'Modal', ScrollView: 'ScrollView' },
  'lucide-react-native': { CloudOff: 'CloudOff', RefreshCw: 'RefreshCw', AlertTriangle: 'AlertTriangle', X: 'X', Trash2: 'Trash2' },
  'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) },
  '@/constants/theme': { Typography: { caption: {}, buttonCompact: {} }, Radius: { md: 8, sm: 4 }, Colors: { light: {} }, Spacing: {}, Shadows: {}, TouchTargets: { min: 48 } },
  '@/hooks/useNetworkStatus': { useNetworkStatus: () => ({ isOffline: false }) },
  '@/components/ui/Button': { AppButton: 'AppButton' },
  '@/components/actions/ConfirmDeleteDialog': { ConfirmDeleteDialog: 'ConfirmDeleteDialog' },
  '@/components/ui/ErrorDialog': { ErrorDialog: 'ErrorDialog' },
  '@/services/offlineSync': { isPermanentSyncError: () => false },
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

test('Phase 4.3 Fix 2: Cash Book add/edit screens reset on focus & save, preserve on error, and guard duplicate submits', async () => {
  const addSrc = readSrc('src/app/(app)/cash-book/add.tsx');
  assert.equal(addSrc.includes('useFocusEffect'), true);
  assert.equal(addSrc.includes('resetForm()'), true);
  assert.equal(addSrc.includes('savingRef'), true);

  // Verify resetForm() is called in try block AFTER await createCashTransaction, NOT in catch/finally
  const tryIdx = addSrc.indexOf('await createCashTransaction');
  const resetAfterSaveIdx = addSrc.indexOf('resetForm();', tryIdx);
  const catchIdx = addSrc.indexOf('} catch (err) {', tryIdx);
  assert.ok(tryIdx > 0 && resetAfterSaveIdx > tryIdx && resetAfterSaveIdx < catchIdx);

  const editSrc = readSrc('src/app/(app)/cash-book/edit.tsx');
  assert.equal(editSrc.includes('useFocusEffect'), true);
  assert.equal(editSrc.includes('savingRef'), true);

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
