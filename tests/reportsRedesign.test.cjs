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

function loadModules() {
  const dateUtils = loadTs('src/lib/dateUtils.ts');
  const finance = loadTs('src/lib/finance.ts', {
    '@/lib/dateUtils': dateUtils,
  });
  const laborShifts = loadTs('src/lib/laborShifts.ts');
  const siteAccounts = loadTs('src/lib/siteAccounts.ts', {
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/dateUtils': dateUtils,
  });
  const siteAccountsLedger = loadTs('src/lib/siteAccountsLedger.ts', {
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
  });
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
  const expenseSuggestions = loadTs('src/lib/expenseSuggestions.ts', {
    '@/lib/constants/expenses': { EXPENSE_CATEGORIES: [] },
  });
  const supplierAccounts = loadTs('src/lib/supplierAccounts.ts', {
    '@/lib/expenseSuggestions': expenseSuggestions,
    '@/lib/finance': finance,
    '@/lib/reportsCalculations': reportsCalculations,
    '@/lib/siteAccountsLedger': siteAccountsLedger,
  });
  const weeklySalaryCalculations = loadTs('src/lib/weeklySalaryCalculations.ts', {
    '@/lib/laborShifts': laborShifts,
    '@/lib/finance': finance,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
  });
  const reportsV2 = loadTs('src/lib/reportsV2.ts', {
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/laborShifts': laborShifts,
    '@/lib/finance': finance,
    '@/lib/dateUtils': dateUtils,
    '@/lib/reportsCalculations': reportsCalculations,
    '@/lib/exportUtils': exportUtils,
    '@/lib/weeklySalaryCalculations': weeklySalaryCalculations,
  });

  return {
    siteAccounts,
    reportsCalculations,
    supplierAccounts,
    reportsV2,
  };
}

const SITE_A = '11111111-1111-4111-8111-111111111111';
const SITE_B = '22222222-2222-4222-8222-222222222222';
const OWNER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeFixtures() {
  const sites = [
    {
      id: SITE_A,
      name: 'Alpha Towers',
      location: 'Chennai',
      type: 'Commercial',
      progress: 50,
      status: 'On Track',
      budget: '₹1,00,000',
    },
    {
      id: SITE_B,
      name: 'Beta Villas',
      location: 'Madurai',
      type: 'Residential',
      progress: 30,
      status: 'On Track',
      budget: '50000',
    },
  ];

  const expenses = [
    {
      id: 'exp-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'OPC 53 Cement',
      amount: 16000,
      category: 'Materials',
      payment_status: 'Paid',
      expense_date: '2026-12-10',
      entry_kind: 'material_purchase',
      entry_mode: 'quantity_rate',
      quantity: 50,
      unit: 'Bags',
      rate: 320,
      vendor: 'Sri Lakshmi Traders',
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      deleted_at: null,
      created_at: '2026-12-10T10:00:00Z',
    },
    {
      id: 'exp-2',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'JCB Excavation',
      amount: 4000,
      category: 'Equipment',
      payment_status: 'Paid',
      expense_date: '2026-12-15',
      entry_kind: 'expense',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      vendor: 'Murugan Earthmovers',
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      deleted_at: null,
      created_at: '2026-12-15T10:00:00Z',
    },
    // Linked duplicate cost should have costImpact 0
    {
      id: 'exp-linked',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'Duplicate Linked Material',
      amount: 9999,
      category: 'Materials',
      payment_status: 'Paid',
      expense_date: '2026-12-15',
      entry_kind: 'material_purchase',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      vendor: 'Sri Lakshmi Traders',
      linked_material_id: 'mat-1',
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      deleted_at: null,
      created_at: '2026-12-15T11:00:00Z',
    },
    // Labour advance (cash movement, not project cost)
    {
      id: 'exp-adv',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'Masonry Advance',
      amount: 1000,
      category: 'Labour',
      payment_status: 'Paid',
      expense_date: '2026-12-14',
      entry_kind: 'labour_advance',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      vendor: 'Raju Mason',
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      deleted_at: null,
      created_at: '2026-12-14T12:00:00Z',
    },
    {
      id: 'exp-b1',
      owner_id: OWNER_A,
      site_id: SITE_B,
      title: 'River Sand',
      amount: 12000,
      category: 'Materials',
      payment_status: 'Paid',
      expense_date: '2026-12-15',
      entry_kind: 'material_purchase',
      entry_mode: 'quantity_rate',
      quantity: 2,
      unit: 'Loads',
      rate: 6000,
      vendor: 'Sri Lakshmi Traders Co',
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      deleted_at: null,
      created_at: '2026-12-15T09:00:00Z',
    },
  ];

  const materials = [
    {
      id: 'mat-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      name: 'TMT Steel 12mm',
      category: 'Steel',
      quantity: 100,
      unit: 'Kg',
      status: 'Available',
      used: 20,
      received: 100,
      unit_price: 70,
      total_cost: 7000,
      supplier: 'Sri Lakshmi Traders',
      remarks: null,
      purchase_date: '2026-12-11',
      last_updated: '2026-12-11',
      created_at: '2026-12-11T08:00:00Z',
      updated_at: '2026-12-11T08:00:00Z',
      deleted_at: null,
    },
  ];

  const laborRows = [
    {
      id: 'lab-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      work_date: '2026-12-15',
      mason_count: 2,
      mason_rate: 1000,
      men_helper_count: 2,
      men_helper_rate: 600,
      women_helper_count: 0,
      women_helper_rate: 0,
      painter_count: 1,
      painter_rate: 900,
      carpenter_count: 0,
      carpenter_rate: 0,
      plumber_count: 0,
      plumber_rate: 0,
      electrician_count: 0,
      electrician_rate: 0,
      bar_bender_count: 0,
      bar_bender_rate: 0,
      welder_count: 0,
      welder_rate: 0,
      flooring_count: 0,
      flooring_rate: 0,
      shift_counts: null,
      lump_sum_entries: {
        _custom_works: [{ key: 'custom:tile work', name: 'Tile Work', count: 1, rate: 800 }],
      },
      created_at: '2026-12-15T18:00:00Z',
      updated_at: '2026-12-15T18:00:00Z',
    },
  ];

  return { sites, expenses, materials, laborRows };
}

test('Site-wise report uses canonical lifetime budget & separates period expense when date filtered', () => {
  const { siteAccounts, reportsV2 } = loadModules();
  const { sites, expenses, materials, laborRows } = makeFixtures();

  const lifetimeSiteA = siteAccounts.computeSiteAccountSummary({
    siteId: SITE_A,
    projectBudget: 100000,
    expenses,
    materials,
    laborRows,
  });

  // Alpha Towers lifetime: 16000 + 4000 + 7000 + (2000 + 1200 + 900 + 800 = 4900) = 31900
  assert.equal(lifetimeSiteA.projectCost.total, 31900);
  assert.equal(lifetimeSiteA.budget.remainingBudget, 68100);

  const periodReport = reportsV2.buildSiteWiseReport({
    sites,
    selectedSiteId: 'all',
    dateRange: { start: '2026-12-15', end: '2026-12-15', isAllTime: false },
    expenses,
    materials,
    laborRows,
  });

  assert.equal(periodReport.matchingSiteCount, 2);
  assert.equal(periodReport.isPeriodFiltered, true);
  // Lifetime summary totals remain unaffected by date filter:
  assert.equal(periodReport.summary.totalBudget, 150000);
  assert.equal(periodReport.summary.totalExpense, 43900); // 31900 + 12000
  assert.equal(periodReport.summary.remainingBudget, 106100);
  // Period expense only counts 2026-12-15: 4000 + 4900 + 12000 = 20900
  assert.equal(periodReport.summary.periodExpense, 20900);

  const csv = reportsV2.buildSiteWiseCsv(periodReport);
  const totalRow = csv.rows[csv.rows.length - 1];
  assert.equal(totalRow[1], periodReport.summary.totalBudget);
  assert.equal(totalRow[2], periodReport.summary.totalExpense);
  assert.equal(totalRow[5], periodReport.summary.periodExpense);
});

test('Expenses report includes material purchases, historical materials, aggregated daily labour & supports search', () => {
  const { reportsV2 } = loadModules();
  const { sites, expenses, materials, laborRows } = makeFixtures();

  const allReport = reportsV2.buildExpensesReport({
    sites,
    selectedSiteId: 'all',
    dateRange: { start: '', end: '', isAllTime: true },
    expenses,
    materials,
    laborRows,
  });

  // Excludes labour_advance and linked duplicate, includes exp-1, exp-2, exp-b1, mat-1, lab-1
  assert.equal(allReport.matchingCount, 5);
  assert.equal(allReport.totalAmount, 43900);

  const labourEntry = allReport.entries.find((e) => e.entryKind === 'labour_wages');
  assert.ok(labourEntry);
  assert.equal(labourEntry.amount, 4900);

  const cementEntry = allReport.entries.find((e) => e.description === 'OPC 53 Cement');
  assert.equal(cementEntry.supplierName, 'Sri Lakshmi Traders');
  assert.equal(cementEntry.quantityRateText, '50 Bags × ₹320');

  const supplierSearch = reportsV2.buildExpensesReport({
    sites,
    selectedSiteId: 'all',
    dateRange: { start: '', end: '', isAllTime: true },
    searchQuery: 'murugan',
    expenses,
    materials,
    laborRows,
  });
  assert.equal(supplierSearch.matchingCount, 1);
  assert.equal(supplierSearch.totalAmount, 4000);

  const csv = reportsV2.buildExpensesReportCsv(allReport);
  assert.equal(csv.rows[csv.rows.length - 1][8], allReport.totalAmount);
  const pdf = reportsV2.buildExpensesReportPdfHtml(
    allReport,
    { start: '', end: '', isAllTime: true },
    'All Sites',
  );
  assert.ok(pdf.includes('₹43,900'));
});

test('Labour report supports Masonry, Painting, Custom Work, advance deductions & prevents double counting', () => {
  const { reportsV2 } = loadModules();
  const { sites, expenses, laborRows } = makeFixtures();

  const report = reportsV2.buildLabourReport({
    sites,
    selectedSiteId: SITE_A,
    dateRange: { start: '', end: '', isAllTime: true },
    laborRows,
    expenses,
    now: new Date('2026-12-16T12:00:00Z'),
  });

  assert.equal(report.matchingSiteCount, 1);
  const siteA = report.sites[0];
  assert.equal(siteA.totalWages, 4900);
  assert.equal(siteA.advancesPaid, 1000);
  assert.equal(siteA.settlementsPaid, 0);
  assert.equal(siteA.netBalance, 3900);

  const workLabels = siteA.workBreakdown.map((w) => w.label);
  assert.ok(workLabels.includes('Masonry'));
  assert.ok(workLabels.includes('Painting'));
  assert.ok(workLabels.includes('Tile Work'));

  // Weekly salary summary deducts eligible advance (1000) from weekly gross wages (4900)
  assert.equal(siteA.weeklySummary.grossWages, 4900);
  assert.equal(siteA.weeklySummary.advancesDeducted, 1000);
  assert.equal(siteA.weeklySummary.netSalary, 3900);

  const csv = reportsV2.buildLabourReportCsv(report);
  assert.equal(csv.rows[csv.rows.length - 1][3], report.totals.totalWages);
});

test('Suppliers report consolidates cross-site totals without merging distinct suppliers', () => {
  const { siteAccounts, supplierAccounts, reportsV2 } = loadModules();
  const { sites, expenses, materials } = makeFixtures();

  const unified = siteAccounts.buildUnifiedLedgerEntries({ expenses, materials });
  const siteNameById = new Map(sites.map((s) => [s.id, s.name]));
  const scoped = supplierAccounts.filterOwnerScopedSupplierEntries({
    entries: unified,
    ownerId: OWNER_A,
    allowedSiteIds: new Set([SITE_A, SITE_B]),
    siteNameById,
  });

  const dir = supplierAccounts.buildSupplierDirectory(scoped, '');
  // 'Sri Lakshmi Traders', 'Sri Lakshmi Traders Co', 'Murugan Earthmovers', and 'Raju Mason' stay distinct
  assert.equal(dir.length, 4);
  const lakshmi = dir.find((d) => d.displayName === 'Sri Lakshmi Traders');
  assert.ok(lakshmi);
  // exp-1 (16000) + mat-1 (7000), linked exp-linked excluded from costImpact
  assert.equal(lakshmi.purchaseExpenseTotal, 23000);

  const csv = reportsV2.buildSupplierDirectoryCsv(dir);
  assert.equal(csv.rows[csv.rows.length - 1][3], 39000); // 23000 + 12000 + 4000
});
