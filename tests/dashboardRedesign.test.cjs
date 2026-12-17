'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = process.cwd();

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
      if (!name.startsWith('@/') && !name.startsWith('.')) {
        return require(name);
      }
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

function loadDashboardModule(mockData = {}) {
  const dateUtils = loadTs('src/lib/dateUtils.ts');
  const siteStatus = loadTs('src/lib/siteStatus.ts');
  const finance = loadTs('src/lib/finance.ts', {
    '@/lib/dateUtils': dateUtils,
  });
  const laborShifts = loadTs('src/lib/laborShifts.ts');
  const siteAccounts = loadTs('src/lib/siteAccounts.ts', {
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/dateUtils': dateUtils,
  });

  const sites = mockData.sites || [];
  const expenses = mockData.expenses || [];
  const materials = mockData.materials || [];
  const laborRows = mockData.laborRows || [];

  const makeQuery = (rows) => {
    const chain = {
      select: () => chain,
      is: () => chain,
      gte: () => chain,
      lte: () => chain,
      or: () => chain,
      order: () => chain,
      limit: () => chain,
      then: (resolve, reject) => Promise.resolve({ data: rows, error: null }).then(resolve, reject),
    };
    return chain;
  };

  const supabaseStub = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }),
    },
    from: (table) => {
      if (table === 'sites') return makeQuery(sites.filter((s) => !s.deleted_at));
      if (table === 'expenses') return makeQuery(expenses.filter((e) => !e.deleted_at));
      if (table === 'materials') return makeQuery(materials.filter((m) => !m.deleted_at));
      if (table === 'site_labor_daily') return makeQuery(laborRows);
      return makeQuery([]);
    },
  };

  const dashboard = loadTs('src/services/dashboard.ts', {
    '@/lib/supabase': { supabase: supabaseStub },
    '@/types/dashboard': {},
    '@/services/siteLabor': {
      calculateRecordLaborCount: laborShifts.calculateRecordLaborCount,
      calculateRecordLaborCost: laborShifts.calculateRecordLaborCost,
    },
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/siteStatus': siteStatus,
    './offlineStorage': {
      offlineStorage: {
        get: async () => null,
        set: async () => {},
      },
    },
    './networkStatus': {
      networkStatus: {
        refresh: async () => {},
        getNetworkState: () => ({ isConnected: true }),
        confirmSupabaseReachable: () => {},
      },
    },
    './sites': {
      formatDatabaseError: (err, fallback) => (err && err.message) || fallback,
      getSitesWithCache: async () => ({
        data: sites.filter((s) => !s.deleted_at),
        isCached: false,
        cachedAt: null,
      }),
      parseBudgetInput: (val) => {
        if (!val || !String(val).trim()) return null;
        const n = Number(String(val).replace(/[₹,\s]/g, ''));
        return Number.isFinite(n) && n >= 0 ? n : null;
      },
    },
    '@/lib/dataSync': {
      dataSync: {
        isStale: () => false,
      },
    },
    '@/lib/requestCache': {
      fetchAllSupabasePages: async (buildQuery) => {
        const res = await buildQuery();
        return res.data || [];
      },
      getWithShortTtl: async (_uid, _key, _ttl, fn) => fn(),
    },
  });

  return { dashboard, finance, siteAccounts, laborShifts, dateUtils };
}

test('computeLifetimeBudgetOverview handles complete, over-budget, partial, zero, and missing budgets', () => {
  const { dashboard } = loadDashboardModule();

  // Complete budget coverage
  const complete = dashboard.computeLifetimeBudgetOverview(
    [
      { budget: 1000000 },
      { budget: 500000 },
      { budget: 999999, deleted_at: '2026-01-01T00:00:00Z' }, // deleted, excluded
    ],
    600000,
  );
  assert.equal(complete.totalBudget, 1500000);
  assert.equal(complete.totalExpense, 600000);
  assert.equal(complete.remainingBudget, 900000);
  assert.equal(complete.utilizationPercent, 40);
  assert.equal(complete.isOverBudget, false);
  assert.equal(complete.budgetCoverage, 'complete');

  // Over-budget condition
  const overBudget = dashboard.computeLifetimeBudgetOverview(
    [{ budget: 500000 }],
    625000,
  );
  assert.equal(overBudget.remainingBudget, -125000);
  assert.equal(overBudget.utilizationPercent, 125);
  assert.equal(overBudget.isOverBudget, true);
  assert.equal(overBudget.budgetCoverage, 'complete');

  // Partial budget coverage (one missing, one zero, one budgeted) -> remainingBudget must be null
  const partial = dashboard.computeLifetimeBudgetOverview(
    [{ budget: 1000000 }, { budget: null }, { budget: 0 }],
    400000,
  );
  assert.equal(partial.totalBudget, 1000000);
  assert.equal(partial.budgetCoverage, 'partial');
  assert.equal(partial.remainingBudget, null);
  assert.equal(partial.sitesWithBudgetCount, 1);
  assert.equal(partial.missingBudgetCount, 1);
  assert.equal(partial.zeroBudgetCount, 1);

  // All budgets missing or zero -> none
  const none = dashboard.computeLifetimeBudgetOverview(
    [{ budget: null }, { budget: 0 }],
    250000,
  );
  assert.equal(none.totalBudget, 0);
  assert.equal(none.budgetCoverage, 'none');
  assert.equal(none.remainingBudget, null);
  assert.equal(none.utilizationPercent, null);
  assert.equal(none.isOverBudget, false);
});

test('computeSiteStatusCounts counts all existing statuses, omits absent On Hold, and handles empty/single-status', () => {
  const { dashboard } = loadDashboardModule();

  // Empty
  assert.deepEqual(dashboard.computeSiteStatusCounts([]), []);

  // Single-status
  assert.deepEqual(
    dashboard.computeSiteStatusCounts([
      { status: 'In Progress' },
      { status: 'In Progress' },
    ]),
    [{ status: 'In Progress', count: 2 }],
  );

  // Mixed statuses without On Hold (legacy On Track, Finishing, Delayed map to In Progress)
  const withoutHold = dashboard.computeSiteStatusCounts([
    { status: 'In Progress' },
    { status: 'Completed' },
    { status: 'Delayed' },
    { status: 'On Track' },
    { status: 'Finishing' },
    { status: 'In Progress' },
    { status: 'On Hold', deleted_at: '2026-01-01T00:00:00Z' },
  ]);
  assert.deepEqual(withoutHold, [
    { status: 'In Progress', count: 5 },
    { status: 'Completed', count: 1 },
  ]);

  // With On Hold
  const withHold = dashboard.computeSiteStatusCounts([
    { status: 'In Progress' },
    { status: 'On Hold' },
    { status: 'Completed' },
  ]);
  assert.deepEqual(withHold, [
    { status: 'In Progress', count: 1 },
    { status: 'Completed', count: 1 },
    { status: 'On Hold', count: 1 },
  ]);
});

test('getDashboardMetrics prevents duplicate counting of advances, settlements, and linked expenses and matches Reports', async () => {
  const sites = [
    { id: 'site-1', name: 'Site Alpha', status: 'In Progress', budget: 500000, deleted_at: null },
    { id: 'site-2', name: 'Site Beta', status: 'Completed', budget: 300000, deleted_at: null },
    { id: 'site-del', name: 'Deleted Site', status: 'In Progress', budget: 900000, deleted_at: '2026-01-01T00:00:00Z' },
  ];

  const expenses = [
    // Real expense (counted)
    {
      id: 'exp-1',
      site_id: 'site-1',
      owner_id: 'user-1',
      title: 'Site Electricity',
      amount: 10000,
      category: 'Utilities',
      expense_date: '2026-02-01',
      payment_status: 'Paid',
      entry_kind: 'expense',
      entry_mode: 'lump_sum',
      deleted_at: null,
    },
    // Labour advance (must NOT add to totalExpense)
    {
      id: 'exp-adv',
      site_id: 'site-1',
      owner_id: 'user-1',
      title: 'Mason Advance',
      amount: 5000,
      category: 'Labour',
      expense_date: '2026-02-02',
      payment_status: 'Paid',
      entry_kind: 'labour_advance',
      entry_mode: 'lump_sum',
      deleted_at: null,
    },
    // Weekly salary settlement (must NOT add to totalExpense)
    {
      id: 'exp-set',
      site_id: 'site-1',
      owner_id: 'user-1',
      title: 'Weekly Settlement',
      amount: 15000,
      category: 'Labour',
      expense_date: '2026-02-07',
      payment_status: 'Paid',
      entry_kind: 'labour_settlement',
      entry_mode: 'lump_sum',
      deleted_at: null,
    },
    // Linked legacy expense (must NOT double count)
    {
      id: 'exp-linked',
      site_id: 'site-2',
      owner_id: 'user-1',
      title: 'Cement Linked',
      amount: 25000,
      category: 'Material',
      expense_date: '2026-02-03',
      payment_status: 'Paid',
      entry_kind: 'expense',
      entry_mode: 'lump_sum',
      linked_material_id: 'mat-1',
      deleted_at: null,
    },
  ];

  const materials = [
    {
      id: 'mat-1',
      site_id: 'site-2',
      owner_id: 'user-1',
      name: 'Cement',
      quantity: 50,
      unit_price: 500,
      total_cost: 25000,
      purchase_date: '2026-02-03',
      deleted_at: null,
    },
    {
      id: 'mat-del',
      site_id: 'site-del',
      owner_id: 'user-1',
      name: 'Deleted Site Material',
      quantity: 10,
      unit_price: 1000,
      total_cost: 10000,
      purchase_date: '2026-02-03',
      deleted_at: null,
    },
  ];

  const laborRows = [
    {
      id: 'lab-1',
      site_id: 'site-1',
      owner_id: 'user-1',
      work_date: '2026-02-01',
      mason_count: 2,
      mason_rate: 1000,
    },
  ];

  const { dashboard, finance, siteAccounts, laborShifts, dateUtils } = loadDashboardModule({
    sites,
    expenses,
    materials,
    laborRows,
  });

  const metrics = await dashboard.getDashboardMetrics('user-1', 'all');

  // Expected:
  // Total Budget = 500,000 + 300,000 = 800,000
  // Total Expense = 10,000 (expense) + 25,000 (material) + 2,000 (daily labor) = 37,000
  // Remaining Budget = 800,000 - 37,000 = 763,000
  // Utilization = (37,000 / 800,000) * 100 = 4.625 -> 4.6%
  assert.equal(metrics.totalProjects, 2);
  assert.equal(metrics.totalBudget, 800000);
  assert.equal(metrics.totalExpense, 37000);
  assert.equal(metrics.remainingBudget, 763000);
  assert.equal(metrics.utilizationPercent, 4.6);
  assert.equal(metrics.isOverBudget, false);
  assert.equal(metrics.budgetCoverage, 'complete');
  assert.deepEqual(metrics.statusCounts, [
    { status: 'In Progress', count: 1 },
    { status: 'Completed', count: 1 },
  ]);

  // Cross-check against Reports buildSiteWiseReport
  const exportUtils = loadTs('src/lib/exportUtils.ts', {
    'react-native': { Platform: { OS: 'web' } },
  });
  const reportsCalculations = loadTs('src/lib/reportsCalculations.ts', {
    '@/lib/laborShifts': laborShifts,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
  });
  const weeklySalaryCalculations = loadTs('src/lib/weeklySalaryCalculations.ts', {
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/exportUtils': exportUtils,
  });
  const expenseSuggestions = loadTs('src/lib/expenseSuggestions.ts');
  const siteAccountsLedger = loadTs('src/lib/siteAccountsLedger.ts', {
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
  });
  const supplierAccounts = loadTs('src/lib/supplierAccounts.ts', {
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/expenseSuggestions': expenseSuggestions,
    '@/lib/reportsCalculations': reportsCalculations,
    '@/lib/dateUtils': dateUtils,
    '@/lib/siteAccountsLedger': siteAccountsLedger,
  });
  const reportsV2 = loadTs('src/lib/reportsV2.ts', {
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/laborShifts': laborShifts,
    '@/lib/finance': finance,
    '@/lib/dateUtils': dateUtils,
    '@/lib/reportsCalculations': reportsCalculations,
    '@/lib/exportUtils': exportUtils,
    '@/lib/supplierAccounts': supplierAccounts,
    '@/lib/weeklySalaryCalculations': weeklySalaryCalculations,
  });

  const siteReport = reportsV2.buildSiteWiseReport({
    sites: sites
      .filter((s) => !s.deleted_at)
      .map((s) => ({ id: s.id, name: s.name, location: '', type: 'Residential', progress: 0, status: s.status, budget: String(s.budget) })),
    selectedSiteId: 'all',
    dateRange: { isAllTime: true, start: null, end: null, label: 'All Time' },
    expenses,
    materials,
    laborRows,
  });

  assert.equal(metrics.totalBudget, siteReport.summary.totalBudget);
  assert.equal(metrics.totalExpense, siteReport.summary.totalExpense);
  assert.equal(metrics.remainingBudget, siteReport.summary.remainingBudget);
  assert.equal(metrics.utilizationPercent, siteReport.summary.utilizationPercent);
});
