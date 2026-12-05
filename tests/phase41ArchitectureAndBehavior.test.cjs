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
