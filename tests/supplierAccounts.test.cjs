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

function loadSupplierModules() {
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
  const expenseSuggestions = loadTs('src/lib/expenseSuggestions.ts');
  const logoDataUri = loadTs('src/constants/logoDataUri.ts');
  const exportUtils = loadTs('src/lib/exportUtils.ts', {
    'react-native': { Platform: { OS: 'web' } },
  });
  const reportsCalculations = loadTs('src/lib/reportsCalculations.ts', {
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/exportUtils': exportUtils,
    '@/lib/siteAccounts': siteAccounts,
    '@/constants/logoDataUri': logoDataUri,
    '@/services/materials': {},
  });
  const siteAccountsReport = loadTs('src/lib/siteAccountsReport.ts', {
    '@/constants/logoDataUri': logoDataUri,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/siteAccountsLedger': siteAccountsLedger,
  });
  const supplierAccounts = loadTs('src/lib/supplierAccounts.ts', {
    '@/lib/expenseSuggestions': expenseSuggestions,
    '@/lib/finance': finance,
    '@/lib/reportsCalculations': reportsCalculations,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/siteAccountsLedger': siteAccountsLedger,
  });
  const supplierAccountsReport = loadTs('src/lib/supplierAccountsReport.ts', {
    '@/constants/logoDataUri': logoDataUri,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
    '@/lib/finance': finance,
    '@/lib/reportsCalculations': reportsCalculations,
    '@/lib/siteAccountsLedger': siteAccountsLedger,
    '@/lib/siteAccountsReport': siteAccountsReport,
    '@/lib/supplierAccounts': supplierAccounts,
  });

  return {
    siteAccounts,
    supplierAccounts,
    supplierAccountsReport,
    exportUtils,
  };
}

function makeSampleData(siteAccounts) {
  const expenses = [
    // Site A: Material purchase (cash outflow + cost)
    {
      id: 'exp-1',
      owner_id: 'owner-1',
      site_id: 'site-a',
      title: 'OPC Cement 53 Grade',
      amount: 16000,
      category: 'Materials',
      payment_status: 'Paid',
      expense_date: '2026-03-10',
      vendor: '  Sri   Balaji Traders ',
      entry_kind: 'material_purchase',
      entry_mode: 'quantity_rate',
      quantity: 50,
      unit: 'Bags',
      rate: 320,
      deleted_at: null,
    },
    // Site B: Same supplier with different casing/spacing + Pending (cost only, no cash outflow)
    {
      id: 'exp-2',
      owner_id: 'owner-1',
      site_id: 'site-b',
      title: 'TMT Steel 12mm',
      amount: 25000,
      category: 'Materials',
      payment_status: 'Pending',
      expense_date: '2026-03-15',
      vendor: 'sri balaji traders',
      entry_kind: 'material_purchase',
      entry_mode: 'quantity_rate',
      quantity: 500,
      unit: 'Kg',
      rate: 50,
      deleted_at: null,
    },
    // Site B: Separate supplier_payment linked to exp-2 (cash outflow only, no duplicate cost)
    {
      id: 'exp-3',
      owner_id: 'owner-1',
      site_id: 'site-b',
      title: 'Advance to Sri Balaji Traders',
      amount: 10000,
      category: 'Supplier Payment',
      payment_status: 'Paid',
      expense_date: '2026-03-18',
      vendor: 'Sri Balaji Traders',
      entry_kind: 'supplier_payment',
      entry_mode: 'lump_sum',
      linked_expense_id: 'exp-2',
      deleted_at: null,
    },
    // Site A: Distinct supplier with similar prefix (must NOT merge!)
    {
      id: 'exp-4',
      owner_id: 'owner-1',
      site_id: 'site-a',
      title: 'Sand Supply',
      amount: 8000,
      category: 'Materials',
      payment_status: 'Paid',
      expense_date: '2026-03-12',
      vendor: 'Sri Balaji',
      entry_kind: 'expense',
      entry_mode: 'lump_sum',
      deleted_at: null,
    },
    // Other owner record (must be isolated out)
    {
      id: 'exp-other',
      owner_id: 'owner-2',
      site_id: 'site-other',
      title: 'Other Owner Cement',
      amount: 99999,
      category: 'Materials',
      payment_status: 'Paid',
      expense_date: '2026-03-14',
      vendor: 'Sri Balaji Traders',
      entry_kind: 'material_purchase',
      entry_mode: 'lump_sum',
      deleted_at: null,
    },
  ];

  // Legacy material row for Site A
  const materials = [
    {
      id: 'mat-1',
      owner_id: 'owner-1',
      site_id: 'site-a',
      name: 'River Sand Legacy',
      category: 'Sand',
      quantity: 2,
      unit: 'Loads',
      status: 'In Stock',
      used: 0,
      received: 2,
      unit_price: 4500,
      total_cost: 9000,
      supplier: 'Sri Balaji Traders',
      purchase_date: '2026-02-20',
      created_at: '2026-02-20T00:00:00Z',
      updated_at: '2026-02-20T00:00:00Z',
      last_updated: '2026-02-20T00:00:00Z',
      deleted_at: null,
    },
  ];

  return siteAccounts.buildUnifiedLedgerEntries({ expenses, materials });
}

test('normalizes whitespace/case for matching while preserving display names and keeping distinct suppliers separate', () => {
  const { siteAccounts, supplierAccounts } = loadSupplierModules();
  const unified = makeSampleData(siteAccounts);
  const siteNameById = new Map([
    ['site-a', 'Alpha Towers'],
    ['site-b', 'Beta Residency'],
  ]);

  const ownerScoped = supplierAccounts.filterOwnerScopedSupplierEntries({
    entries: unified,
    ownerId: 'owner-1',
    allowedSiteIds: new Set(['site-a', 'site-b']),
    siteNameById,
  });

  // Other owner record is excluded
  assert.equal(ownerScoped.some((e) => e.sourceId === 'exp-other'), false);
  assert.equal(ownerScoped.length, 5);

  const directory = supplierAccounts.buildSupplierDirectory(ownerScoped);
  assert.equal(directory.length, 2);

  const balajiTraders = directory.find((d) => d.key === 'sri balaji traders');
  const balajiShort = directory.find((d) => d.key === 'sri balaji');
  assert.ok(balajiTraders);
  assert.ok(balajiShort);
  assert.equal(balajiTraders.transactionCount, 4);
  assert.equal(balajiTraders.siteCount, 2);
  assert.equal(balajiShort.transactionCount, 1);
  assert.equal(balajiShort.displayName, 'Sri Balaji');
});

test('computes purchases/expenses and actual cash movements separately without double counting across sites and date filters', () => {
  const { siteAccounts, supplierAccounts } = loadSupplierModules();
  const unified = makeSampleData(siteAccounts);
  const ownerScoped = supplierAccounts.filterOwnerScopedSupplierEntries({
    entries: unified,
    ownerId: 'owner-1',
    allowedSiteIds: new Set(['site-a', 'site-b']),
    siteNameById: { 'site-a': 'Alpha Towers', 'site-b': 'Beta Residency' },
  });

  const allTimeView = supplierAccounts.buildSupplierAccountView({
    allOwnerEntries: ownerScoped,
    supplierKey: 'sri balaji traders',
    selectedSiteId: 'all',
    dateRange: { start: '', end: '', isAllTime: true },
  });

  // Purchases/Expenses: 16000 (exp-1) + 25000 (exp-2) + 0 (exp-3 supplier_payment) + 9000 (mat-1 legacy) = 50000
  assert.equal(allTimeView.summary.purchaseExpenseTotal, 50000);
  // Cash Paid Out: 16000 (exp-1) + 0 (exp-2 Pending) + 10000 (exp-3) + 0 (mat-1 legacy) = 26000
  assert.equal(allTimeView.summary.cashOutTotal, 26000);
  assert.equal(allTimeView.summary.siteCount, 2);
  assert.equal(allTimeView.siteBreakdown.length, 2);

  // Site-wise filter
  const siteBView = supplierAccounts.buildSupplierAccountView({
    allOwnerEntries: ownerScoped,
    supplierKey: 'sri balaji traders',
    selectedSiteId: 'site-b',
    dateRange: { start: '', end: '', isAllTime: true },
  });
  assert.equal(siteBView.summary.purchaseExpenseTotal, 25000);
  assert.equal(siteBView.summary.cashOutTotal, 10000);
  assert.equal(siteBView.transactions.length, 2);

  // Date-range filter (March only excludes mat-1 from Feb)
  const marchView = supplierAccounts.buildSupplierAccountView({
    allOwnerEntries: ownerScoped,
    supplierKey: 'sri balaji traders',
    selectedSiteId: 'all',
    dateRange: { start: '2026-03-01', end: '2026-03-31', isAllTime: false },
  });
  assert.equal(marchView.summary.purchaseExpenseTotal, 41000);
  assert.equal(marchView.summary.cashOutTotal, 26000);
  assert.equal(marchView.fullSummary.purchaseExpenseTotal, 50000);
});

test('exports full and filtered supplier CSV and PDF HTML with required columns, isolation, and no Paid/Unpaid/Pending', () => {
  const { siteAccounts, supplierAccounts, supplierAccountsReport, exportUtils } = loadSupplierModules();
  const unified = makeSampleData(siteAccounts);
  const ownerScoped = supplierAccounts.filterOwnerScopedSupplierEntries({
    entries: unified,
    ownerId: 'owner-1',
    allowedSiteIds: new Set(['site-a', 'site-b']),
    siteNameById: { 'site-a': 'Alpha Towers', 'site-b': 'Beta Residency' },
  });

  const view = supplierAccounts.buildSupplierAccountView({
    allOwnerEntries: ownerScoped,
    supplierKey: 'sri balaji traders',
    selectedSiteId: 'site-a',
    dateRange: { start: '2026-03-01', end: '2026-03-31', isAllTime: false },
  });

  const filteredReport = supplierAccountsReport.prepareSupplierAccountsReportData({
    supplierName: view.summary.displayName,
    supplierKey: view.summary.supplierKey,
    scope: 'filtered',
    siteLabel: 'Alpha Towers',
    dateRange: { start: '2026-03-01', end: '2026-03-31', isAllTime: false },
    entries: view.transactions,
    ownerId: 'owner-1',
    allowedSiteIds: new Set(['site-a', 'site-b']),
  });

  assert.equal(filteredReport.entries.length, 1);
  assert.equal(filteredReport.summary.purchaseExpenseTotal, 16000);
  assert.equal(filteredReport.summary.cashOutTotal, 16000);

  const csvPayload = supplierAccountsReport.buildSupplierAccountsReportCsv(filteredReport);
  const csvStr = exportUtils.buildCsvContent(csvPayload.headers, csvPayload.rows);
  assert.ok(csvStr.startsWith('\uFEFF'));
  assert.ok(csvStr.includes('Date,Site,Transaction Type,Description,Quantity,Unit,Rate,Amount'));
  assert.ok(csvStr.includes('Alpha Towers'));
  assert.ok(csvStr.includes('OPC Cement 53 Grade'));
  assert.ok(!/\b(Unpaid|Pending)\b/.test(csvStr));

  const fullReport = supplierAccountsReport.prepareSupplierAccountsReportData({
    supplierName: view.fullSummary.displayName,
    supplierKey: view.fullSummary.supplierKey,
    scope: 'full',
    siteLabel: 'All Sites',
    dateRange: { start: '', end: '', isAllTime: true },
    entries: view.fullTransactions,
    ownerId: 'owner-1',
    allowedSiteIds: new Set(['site-a', 'site-b']),
  });
  assert.equal(fullReport.entries.length, 4);

  const html = supplierAccountsReport.buildSupplierAccountsReportPdfHtml(fullReport);
  assert.ok(html.includes('GRN Construction'));
  assert.ok(html.includes('Cross-Site Supplier Accounts Report'));
  assert.ok(html.includes('Site-Wise Breakdown'));
  assert.ok(html.includes('Alpha Towers'));
  assert.ok(html.includes('Beta Residency'));
  assert.ok(!/\b(Unpaid|Pending|Credit Balance)\b/i.test(html));
});
