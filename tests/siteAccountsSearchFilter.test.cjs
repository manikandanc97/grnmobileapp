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

function loadLedgerModules() {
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
  return { siteAccounts, siteAccountsLedger };
}

const SITE_A = '11111111-1111-4111-8111-111111111111';
const SITE_B = '22222222-2222-4222-8222-222222222222';
const OWNER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function buildFixtureDataset(siteAccounts) {
  const expenses = [
    {
      id: 'exp-cement-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'OPC 53 Cement',
      amount: 25600,
      category: null,
      expense_date: '2026-12-17',
      vendor: 'Sri Balaji Traders',
      payment_method: 'Cash',
      payment_status: 'Paid',
      notes: null,
      entry_kind: 'material_purchase',
      entry_mode: 'quantity_rate',
      quantity: 80,
      unit: 'Bags',
      rate: 320,
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      created_at: '2026-12-17T08:00:00Z',
      updated_at: '2026-12-17T08:00:00Z',
      deleted_at: null,
    },
    {
      id: 'exp-jcb-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'Earth Work JCB Excavation',
      amount: 6500,
      category: null,
      expense_date: '2026-12-16',
      vendor: 'Ramesh Earthmovers',
      payment_method: 'UPI',
      payment_status: 'Paid',
      notes: null,
      entry_kind: 'expense',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      created_at: '2026-12-16T08:00:00Z',
      updated_at: '2026-12-16T08:00:00Z',
      deleted_at: null,
    },
    {
      id: 'exp-steel-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'TMT Steel Bars 12mm',
      amount: 64000,
      category: null,
      expense_date: '2026-12-10',
      vendor: 'Sri Balaji Traders',
      payment_method: 'Bank Transfer',
      payment_status: 'Paid',
      notes: null,
      entry_kind: 'material_purchase',
      entry_mode: 'quantity_rate',
      quantity: 2,
      unit: 'Tons',
      rate: 32000,
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      created_at: '2026-12-10T08:00:00Z',
      updated_at: '2026-12-10T08:00:00Z',
      deleted_at: null,
    },
    {
      id: 'exp-pay-in-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'Client Milestone Advance',
      amount: 150000,
      category: null,
      expense_date: '2026-12-17',
      vendor: 'Mr. Sharma',
      payment_method: 'Bank Transfer',
      payment_status: 'Paid',
      notes: null,
      entry_kind: 'payment_in',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      created_at: '2026-12-17T07:00:00Z',
      updated_at: '2026-12-17T07:00:00Z',
      deleted_at: null,
    },
    {
      id: 'exp-pay-out-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'Supplier Account Settlement',
      amount: 20000,
      category: null,
      expense_date: '2026-11-28',
      vendor: 'Sri Balaji Traders',
      payment_method: 'Cash',
      payment_status: 'Paid',
      notes: null,
      entry_kind: 'supplier_payment',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      created_at: '2026-11-28T07:00:00Z',
      updated_at: '2026-11-28T07:00:00Z',
      deleted_at: null,
    },
    {
      id: 'exp-other-site',
      owner_id: OWNER_A,
      site_id: SITE_B,
      title: 'Cement Other Site',
      amount: 5000,
      category: null,
      expense_date: '2026-12-17',
      vendor: 'Sri Balaji Traders',
      payment_method: 'Cash',
      payment_status: 'Paid',
      notes: null,
      entry_kind: 'material_purchase',
      entry_mode: 'quantity_rate',
      quantity: 10,
      unit: 'Bags',
      rate: 500,
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      created_at: '2026-12-17T07:00:00Z',
      updated_at: '2026-12-17T07:00:00Z',
      deleted_at: null,
    },
  ];

  const materials = [
    {
      id: 'mat-cement-legacy',
      owner_id: OWNER_A,
      site_id: SITE_A,
      name: 'PPC Cement',
      category: 'Cement',
      quantity: 40,
      unit: 'bags',
      status: 'Available',
      used: 0,
      received: 40,
      unit_price: 310,
      total_cost: 12400,
      supplier: 'Lakshmi Agencies',
      remarks: null,
      purchase_date: '2026-12-15',
      last_updated: '2026-12-15T10:00:00Z',
      created_at: '2026-12-15T10:00:00Z',
      updated_at: '2026-12-15T10:00:00Z',
      deleted_at: null,
    },
  ];

  const cashTransactions = [
    {
      id: 'cash-out-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      transaction_type: 'OUTWARD',
      amount: 4500,
      particulars: 'JCB Diesel Cash Paid',
      transaction_date: '2026-12-16',
      created_at: '2026-12-16T09:00:00Z',
      updated_at: '2026-12-16T09:00:00Z',
      deleted_at: null,
    },
  ];

  const laborRows = [
    {
      id: 'labor-day-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      work_date: '2026-12-16',
      mason_count: 2,
      mason_rate: 900,
      helper_count: 3,
      helper_rate: 600,
      mason_shifts: 1,
      helper_shifts: 1,
      lump_sum_entries: [],
      custom_work_entries: [],
      created_at: '2026-12-16T18:00:00Z',
      updated_at: '2026-12-16T18:00:00Z',
      deleted_at: null,
    },
  ];

  const allEntries = siteAccounts.buildUnifiedLedgerEntries({
    siteId: SITE_A,
    expenses,
    materials,
    laborRows,
    cashTransactions,
  });

  const fullSummary = siteAccounts.computeSiteAccountSummary({
    siteId: SITE_A,
    expenses,
    materials,
    laborRows,
    cashTransactions,
  });

  return { allEntries, fullSummary };
}

test('Phase 8: case-insensitive partial search across description, material name, and supplier', () => {
  const { siteAccounts, siteAccountsLedger } = loadLedgerModules();
  const { allEntries } = buildFixtureDataset(siteAccounts);
  const ledger = siteAccountsLedger.filterAccountsLedgerEntries(allEntries);

  // Search "cement" (lowercase) matches both "OPC 53 Cement" (expense) and "PPC Cement" (legacy material)
  const cementMatches = siteAccountsLedger.filterSiteAccountLedgerEntries(ledger, {
    ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    query: '  CeMeNt ',
  });
  assert.equal(cementMatches.length, 2);
  assert.ok(cementMatches.some((e) => e.description === 'OPC 53 Cement'));
  assert.ok(cementMatches.some((e) => e.description === 'PPC Cement'));

  // Search "jcb" matches both "Earth Work JCB Excavation" and "JCB Diesel Cash Paid"
  const jcbMatches = siteAccountsLedger.filterSiteAccountLedgerEntries(ledger, {
    ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    query: 'jcb',
  });
  assert.equal(jcbMatches.length, 2);

  // Search partial supplier name "balaji" matches all Sri Balaji Traders entries on SITE_A only (not SITE_B)
  const supplierMatches = siteAccountsLedger.filterSiteAccountLedgerEntries(ledger, {
    ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    query: 'balaji',
  });
  assert.equal(supplierMatches.length, 3);
  assert.ok(supplierMatches.every((e) => e.siteId === SITE_A));
});

test('Phase 8: expense type and date filters (Today, This Week, This Month, Custom Range) combine cleanly', () => {
  const { siteAccounts, siteAccountsLedger } = loadLedgerModules();
  const { allEntries } = buildFixtureDataset(siteAccounts);
  const ledger = siteAccountsLedger.filterAccountsLedgerEntries(allEntries);
  const refDate = new Date(2026, 11, 17, 12, 0, 0); // 2026-12-17 (Thursday)

  // All Expenses (default) preserves all entries including historical payment records
  const allDefault = siteAccountsLedger.filterSiteAccountLedgerEntries(
    ledger,
    {
      ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
      transactionType: 'all',
    },
    refDate,
  );
  assert.equal(allDefault.length, 8);
  assert.ok(allDefault.some((e) => e.entryKind === 'payment_in'));
  assert.ok(allDefault.some((e) => e.entryKind === 'supplier_payment'));

  // Labour only (aggregated daily labour_wages)
  const labourOnly = siteAccountsLedger.filterSiteAccountLedgerEntries(
    ledger,
    {
      ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
      transactionType: 'labour',
    },
    refDate,
  );
  assert.equal(labourOnly.length, 1); // Aggregated daily labour_wages row
  assert.ok(labourOnly.every((e) => e.entryKind === 'labour_wages'));

  // Other Expenses only (all non-labour construction expenses, including material purchases)
  const otherOnly = siteAccountsLedger.filterSiteAccountLedgerEntries(
    ledger,
    {
      ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
      transactionType: 'other',
    },
    refDate,
  );
  assert.equal(otherOnly.length, 4);
  assert.ok(
    otherOnly.every(
      (e) =>
        e.entryKind === 'expense' ||
        e.entryKind === 'material_purchase' ||
        e.entryKind === 'material_legacy',
    ),
  );
  assert.ok(otherOnly.some((e) => e.description === 'Earth Work JCB Excavation'));
  assert.ok(otherOnly.some((e) => e.description === 'OPC 53 Cement'));
  assert.ok(otherOnly.some((e) => e.description === 'PPC Cement'));

  // Today (2026-12-17)
  const todayMatches = siteAccountsLedger.filterSiteAccountLedgerEntries(
    ledger,
    {
      ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
      dateRange: 'today',
    },
    refDate,
  );
  assert.equal(todayMatches.length, 2);

  // This Week (Mon 2026-12-14 .. Sun 2026-12-20)
  const weekMatches = siteAccountsLedger.filterSiteAccountLedgerEntries(
    ledger,
    {
      ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
      dateRange: 'this_week',
    },
    refDate,
  );
  assert.equal(weekMatches.length, 6);

  // This Month (2026-12-*)
  const monthMatches = siteAccountsLedger.filterSiteAccountLedgerEntries(
    ledger,
    {
      ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
      dateRange: 'this_month',
    },
    refDate,
  );
  assert.equal(monthMatches.length, 7);

  // Combined: search "balaji" + Other Expenses + This Month
  const combined = siteAccountsLedger.filterSiteAccountLedgerEntries(
    ledger,
    {
      query: 'balaji',
      transactionType: 'other',
      dateRange: 'this_month',
      customStartDate: null,
      customEndDate: null,
    },
    refDate,
  );
  assert.equal(combined.length, 2); // Cement + Steel (excludes Nov supplier_payment)

  // Custom date range (even if start/end passed reversed, normalizes inclusively)
  const customMatches = siteAccountsLedger.filterSiteAccountLedgerEntries(
    ledger,
    {
      query: '',
      transactionType: 'all',
      dateRange: 'custom',
      customStartDate: '2026-12-16',
      customEndDate: '2026-12-15',
    },
    refDate,
  );
  assert.equal(customMatches.length, 4); // 15th PPC Cement, 16th JCB, 16th JCB Diesel, 16th daily labour
});

test('Phase 8: filtered totals group compatible units without combining different units and leave full-site summary unchanged', () => {
  const { siteAccounts, siteAccountsLedger } = loadLedgerModules();
  const { allEntries, fullSummary } = buildFixtureDataset(siteAccounts);
  const ledger = siteAccountsLedger.filterAccountsLedgerEntries(allEntries);

  // Filter for "balaji" -> 80 Bags Cement (25,600) + 2 Tons Steel (64,000) + Supplier Payment (20,000)
  const balajiEntries = siteAccountsLedger.filterSiteAccountLedgerEntries(ledger, {
    ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    query: 'balaji',
  });
  const filteredSummary = siteAccountsLedger.computeFilteredLedgerSummary(balajiEntries);

  assert.equal(filteredSummary.matchingCount, 3);
  assert.equal(filteredSummary.expensesTotal, 89600);
  assert.equal(filteredSummary.paymentOut, 109600);
  assert.equal(filteredSummary.paymentIn, 0);
  // Bags and Tons must remain separate
  assert.deepEqual(filteredSummary.quantityTotalsByUnit, [
    { unit: 'Bags', totalQuantity: 80 },
    { unit: 'Tons', totalQuantity: 2 },
  ]);

  // Filter for "cement" -> 80 Bags + 40 bags (compatible case-insensitive unit -> 120 Bags)
  const cementEntries = siteAccountsLedger.filterSiteAccountLedgerEntries(ledger, {
    ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    query: 'cement',
  });
  const cementSummary = siteAccountsLedger.computeFilteredLedgerSummary(cementEntries);
  assert.deepEqual(cementSummary.quantityTotalsByUnit, [
    { unit: 'Bags', totalQuantity: 120 },
  ]);
  assert.equal(cementSummary.expensesTotal, 38000);

  // Full-site summary remains untouched
  assert.equal(fullSummary.paymentIn, 150000);
  assert.equal(fullSummary.projectCost.total, 110300); // 108500 + 1800 daily labour wages
});

test('Phase 8: searches complete ledger beyond first 25 entries, paginates after filtering, and handles empty results', () => {
  const { siteAccounts, siteAccountsLedger } = loadLedgerModules();
  const expenses = [];
  for (let i = 1; i <= 60; i += 1) {
    const day = String(((i - 1) % 28) + 1).padStart(2, '0');
    expenses.push({
      id: `bulk-${String(i).padStart(3, '0')}`,
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: i >= 45 ? `Cement Batch ${i}` : `Sand Load ${i}`,
      amount: 1000,
      category: null,
      expense_date: `2026-12-${day}`,
      vendor: i >= 45 ? 'Deepak Traders' : 'Local Quarry',
      payment_method: 'Cash',
      payment_status: 'Paid',
      notes: null,
      entry_kind: 'material_purchase',
      entry_mode: 'quantity_rate',
      quantity: 10,
      unit: i >= 45 ? 'Bags' : 'Trips',
      rate: 100,
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      created_at: '2026-12-01T08:00:00Z',
      updated_at: '2026-12-01T08:00:00Z',
      deleted_at: null,
    });
  }

  const allEntries = siteAccounts.buildUnifiedLedgerEntries({ siteId: SITE_A, expenses });
  const ledger = siteAccountsLedger.filterAccountsLedgerEntries(allEntries);

  // Search "cement" finds all 16 entries (45..60) across the full 60-entry ledger
  const filtered = siteAccountsLedger.filterSiteAccountLedgerEntries(ledger, {
    ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    query: 'cement',
  });
  assert.equal(filtered.length, 16);

  // Paginate with page size 10 after filtering
  const page1 = siteAccountsLedger.paginateLedgerEntries(filtered, 10);
  assert.equal(page1.items.length, 10);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.totalCount, 16);

  // Chronological date grouping is preserved on filtered items
  const grouped = siteAccountsLedger.buildGroupedLedgerRows(page1.items, '2026-12-28', '2026-12-27');
  assert.ok(grouped.some((r) => r.type === 'header'));
  assert.ok(grouped.some((r) => r.type === 'entry'));

  // Empty results
  const empty = siteAccountsLedger.filterSiteAccountLedgerEntries(ledger, {
    ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    query: 'nonexistent-item-xyz',
  });
  assert.equal(empty.length, 0);
  const emptySummary = siteAccountsLedger.computeFilteredLedgerSummary(empty);
  assert.equal(emptySummary.matchingCount, 0);
  assert.equal(emptySummary.expensesTotal, 0);
  assert.deepEqual(emptySummary.quantityTotalsByUnit, []);
});

test('Phase 8: UI and hook integration preserve theme, smooth keyboard, and exclude prohibited filters', () => {
  const tabSource = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteAccountsTab.tsx'),
    'utf8',
  );
  const sheetSource = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteAccountsFilterSheet.tsx'),
    'utf8',
  );
  const hookSource = fs.readFileSync(
    path.join(ROOT, 'src/hooks/useSiteAccounts.ts'),
    'utf8',
  );

  assert.match(tabSource, /SearchBar/);
  assert.match(tabSource, /SiteAccountsFilterSheet/);
  assert.match(tabSource, /Overall Site Summary/);
  assert.match(tabSource, /Filtered Results/);
  assert.match(tabSource, /Filtered Total/);
  assert.match(tabSource, /Reset Filters/);
  assert.match(tabSource, /keyboardShouldPersistTaps="handled"/);

  assert.match(sheetSource, /Expense Type/);
  assert.match(sheetSource, /All Expenses/);
  assert.match(sheetSource, /Labour/);
  assert.match(sheetSource, /Other Expenses/);
  assert.match(sheetSource, /All Dates/);
  assert.match(sheetSource, /Today/);
  assert.match(sheetSource, /This Week/);
  assert.match(sheetSource, /This Month/);
  assert.match(sheetSource, /Custom Date Range/);

  // Removed options and prohibited filters must not exist in filter sheet
  assert.doesNotMatch(sheetSource, /Materials/);
  assert.doesNotMatch(sheetSource, /Transaction Type/);
  assert.doesNotMatch(sheetSource, /All Transactions/);
  assert.doesNotMatch(sheetSource, /Payment In/);
  assert.doesNotMatch(sheetSource, /Payment Out/);
  assert.doesNotMatch(sheetSource, /\b(Paid|Unpaid|Pending|Outstanding|Cost Code|Category)\b/i);

  // Hook filters before pagination and debounces locally without DB requests on keystroke
  assert.match(hookSource, /filterSiteAccountLedgerEntries/);
  assert.match(hookSource, /computeFilteredLedgerSummary/);
  assert.match(hookSource, /paginateLedgerEntries\(filteredEntries/);
});
